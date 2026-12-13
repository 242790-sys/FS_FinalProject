import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, Repository } from 'typeorm';
import { ArticleStatus } from '../../common/enums/article-status.enum';
import { AppException } from '../../common/exceptions/app.exception';
import {
  ActivityAction,
  EntityType,
} from '../activity-logs/activity-log.constants';
import { ActivityLogService } from '../activity-logs/activity-logs.service';
import { TagDto, TagWithCountDto, toTagDto } from './dto/tag.dto';
import { Tag } from './entities/tag.entity';
import { normalizeTag, NormalizedTag } from './tag-normalize';

const SEARCH_LIMIT = 20;

function tagNotFound(): AppException {
  return new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Tag not found.');
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`);
}

interface TagCountRow {
  id: string;
  name: string;
  slug: string;
  article_count: number;
}

@Injectable()
export class TagsService {
  constructor(
    @InjectRepository(Tag) private readonly tags: Repository<Tag>,
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly activityLogs: ActivityLogService,
  ) {}

  /** Prefix search on the slug (and the display name) for the tag input; top 20 by use. */
  async search(q: string | undefined): Promise<TagDto[]> {
    const prefix = q ? normalizeTag(q) : null;
    if (q && !prefix) return [];
    const params: unknown[] = [ArticleStatus.PUBLISHED, SEARCH_LIMIT];
    let where = '';
    if (prefix) {
      params.push(`${escapeLike(prefix.slug)}%`, `${escapeLike(q ?? '')}%`);
      where = `WHERE t.slug LIKE $3 ESCAPE '\\' OR t.name ILIKE $4 ESCAPE '\\'`;
    }
    const rows: TagCountRow[] = await this.dataSource.query(
      `${this.countSql(where)} ORDER BY article_count DESC, t.slug ASC LIMIT $2`,
      params,
    );
    return rows.map((r) => ({ id: r.id, name: r.name, slug: r.slug }));
  }

  /** Tags with the most published articles (right rail). Unused tags are left out. */
  async popular(limit: number): Promise<TagWithCountDto[]> {
    const rows: TagCountRow[] = await this.dataSource.query(
      `SELECT * FROM (${this.countSql('')}) x
       WHERE x.article_count > 0
       ORDER BY x.article_count DESC, x.slug ASC LIMIT $2`,
      [ArticleStatus.PUBLISHED, limit],
    );
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      slug: r.slug,
      articleCount: Number(r.article_count),
    }));
  }

  /**
   * Replaces an article's tags inside the caller's transaction (creating new tags on the
   * fly). Returns the slugs now on the article, in input order.
   */
  async replaceArticleTags(
    articleId: string,
    tags: readonly NormalizedTag[],
    manager: EntityManager,
  ): Promise<string[]> {
    const resolved = await this.resolve(tags, manager);
    await manager.query('DELETE FROM article_tags WHERE article_id = $1', [
      articleId,
    ]);
    if (resolved.length) {
      await manager.query(
        `INSERT INTO article_tags (article_id, tag_id)
         SELECT $1, unnest($2::uuid[]) ON CONFLICT DO NOTHING`,
        [articleId, resolved.map((t) => t.id)],
      );
    }
    return resolved.map((t) => t.slug);
  }

  /**
   * Finds or creates tags by slug inside the caller's transaction. Existing tags keep
   * their display name. Concurrent creators are handled by ON CONFLICT DO NOTHING.
   * Returns tags in the input order.
   */
  async resolve(
    normalized: readonly NormalizedTag[],
    manager: EntityManager,
  ): Promise<Tag[]> {
    if (normalized.length === 0) return [];
    await manager
      .createQueryBuilder()
      .insert()
      .into(Tag)
      .values(normalized.map((t) => ({ name: t.name, slug: t.slug })))
      .orIgnore()
      .updateEntity(false)
      .execute();
    const found = await manager
      .getRepository(Tag)
      .find({ where: { slug: In(normalized.map((t) => t.slug)) } });
    const bySlug = new Map(found.map((t) => [t.slug, t]));
    return normalized
      .map((t) => bySlug.get(t.slug))
      .filter((t): t is Tag => Boolean(t));
  }

  /** Admin rename: display name and slug both follow the new name. */
  async rename(actorId: string, id: string, rawName: string): Promise<TagDto> {
    const next = normalizeTag(rawName);
    if (!next) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'VALIDATION_ERROR',
        'Name must contain at least one letter or digit.',
        [{ field: 'name', message: 'Must contain a letter or digit.' }],
      );
    }
    return this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(Tag);
      const tag = await repo.findOne({
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!tag) throw tagNotFound();
      if (next.slug !== tag.slug) {
        const clash = await repo.findOne({ where: { slug: next.slug } });
        if (clash) {
          throw new AppException(
            HttpStatus.CONFLICT,
            'TAG_EXISTS',
            `A tag "${clash.name}" already exists.`,
            [{ field: 'name', message: 'Already in use.' }],
          );
        }
      }
      const from = { name: tag.name, slug: tag.slug };
      tag.name = next.name;
      tag.slug = next.slug;
      const saved = await repo.save(tag);
      await this.activityLogs.record(
        {
          actorId,
          action: ActivityAction.TAG_RENAMED,
          entityType: EntityType.TAG,
          entityId: id,
          metadata: { from, to: { name: saved.name, slug: saved.slug } },
        },
        manager,
      );
      return toTagDto(saved);
    });
  }

  /** Deletes the tag; article_tags rows cascade. Version snapshots (M4) keep slugs as text. */
  async remove(actorId: string, id: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(Tag);
      const tag = await repo.findOne({ where: { id } });
      if (!tag) throw tagNotFound();
      await repo.delete({ id });
      await this.activityLogs.record(
        {
          actorId,
          action: ActivityAction.TAG_DELETED,
          entityType: EntityType.TAG,
          entityId: id,
          metadata: { name: tag.name, slug: tag.slug },
        },
        manager,
      );
    });
  }

  /** $1 = PUBLISHED status. */
  private countSql(where: string): string {
    return `SELECT t.id, t.name, t.slug,
              (SELECT COUNT(*)::int FROM article_tags atg
                 JOIN articles a ON a.id = atg.article_id
                WHERE atg.tag_id = t.id AND a.status = $1 AND a.deleted_at IS NULL
              ) AS article_count
         FROM tags t ${where}`;
  }
}
