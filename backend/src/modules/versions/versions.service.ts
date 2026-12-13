import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { AuthUser } from '../../common/interfaces/auth-user.interface';
import { articleNotFound } from '../articles/article-rules';
import { Article } from '../articles/entities/article.entity';
import {
  toVersionDetailDto,
  toVersionSummaryDto,
  VersionDetailDto,
  VersionSummaryDto,
} from './dto/version.dto';
import { ArticleVersion } from './entities/article-version.entity';
import {
  canViewVersions,
  contentChanged,
  VersionContent,
  VersionReason,
  versionNotFound,
} from './version-rules';

/**
 * One statement: bump `articles.current_version` and insert the snapshot of the row as it
 * is now (inside the caller's transaction, so it sees that transaction's writes). Tag slugs
 * are stored sorted. `RETURNING` gives the new version number.
 */
export const SNAPSHOT_SQL = `
  WITH bumped AS (
    UPDATE articles SET current_version = current_version + 1
     WHERE id = $1 AND deleted_at IS NULL
     RETURNING id, current_version, title, excerpt, body_html, category_id, status
  )
  INSERT INTO article_versions (article_id, version_number, title, excerpt, body_html,
      category_id, tag_slugs, status_at_save, reason, restored_from, created_by)
  SELECT b.id, b.current_version, b.title, b.excerpt, b.body_html, b.category_id,
         coalesce((SELECT array_agg(t.slug ORDER BY t.slug)
                     FROM article_tags atg JOIN tags t ON t.id = atg.tag_id
                    WHERE atg.article_id = b.id), '{}'::text[]),
         b.status, $2::varchar, $3::integer, $4::uuid
    FROM bumped b
  RETURNING version_number`;

const CURRENT_CONTENT_SQL = `
  SELECT a.title, a.excerpt, a.body_html, a.category_id,
         coalesce((SELECT array_agg(t.slug ORDER BY t.slug)
                     FROM article_tags atg JOIN tags t ON t.id = atg.tag_id
                    WHERE atg.article_id = a.id), '{}'::text[]) AS tag_slugs
    FROM articles a
   WHERE a.id = $1 AND a.deleted_at IS NULL`;

interface ContentRow {
  title: string;
  excerpt: string | null;
  body_html: string;
  category_id: string | null;
  tag_slugs: string[];
}

/**
 * Article version history (FR-05). Writes happen only through `snapshot()` /
 * `snapshotIfChanged()`, always with the caller's transaction manager; there is no update
 * or delete path (and the DB trigger forbids one).
 */
@Injectable()
export class VersionsService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  /**
   * Records a new version of the article's current state and returns its number.
   * Used for SUBMIT, PUBLISH, RESTORE (with `restoredFrom`) and the first SAVE on create.
   */
  async snapshot(
    manager: EntityManager,
    article: Pick<Article, 'id'>,
    reason: VersionReason,
    actorId: string,
    restoredFrom: number | null = null,
  ): Promise<number> {
    const rows: { version_number: number }[] = await manager.query(
      SNAPSHOT_SQL,
      [article.id, reason, restoredFrom, actorId],
    );
    if (!rows.length) throw articleNotFound();
    return rows[0].version_number;
  }

  /**
   * A manual save: snapshot (reason SAVE) only when the content differs from the latest
   * version. Returns the new version number, or null for a no-op save.
   */
  async snapshotIfChanged(
    manager: EntityManager,
    article: Pick<Article, 'id'>,
    actorId: string,
  ): Promise<number | null> {
    const rows: ContentRow[] = await manager.query(CURRENT_CONTENT_SQL, [
      article.id,
    ]);
    if (!rows.length) throw articleNotFound();
    const current: VersionContent = {
      title: rows[0].title,
      excerpt: rows[0].excerpt,
      bodyHtml: rows[0].body_html,
      categoryId: rows[0].category_id,
      tagSlugs: rows[0].tag_slugs ?? [],
    };
    const latest = await this.latest(manager, article.id);
    if (!contentChanged(latest, current)) return null;
    return this.snapshot(manager, article, 'SAVE', actorId);
  }

  latest(
    manager: EntityManager,
    articleId: string,
  ): Promise<ArticleVersion | null> {
    return manager.getRepository(ArticleVersion).findOne({
      where: { articleId },
      order: { versionNumber: 'DESC' },
    });
  }

  findOne(
    manager: EntityManager,
    articleId: string,
    versionNumber: number,
  ): Promise<ArticleVersion | null> {
    return manager.getRepository(ArticleVersion).findOne({
      where: { articleId, versionNumber },
      relations: { creator: true, category: true },
    });
  }

  // ----------------------------------------------------------------- reads

  /** `GET /articles/:id/versions`, newest first. */
  async list(actor: AuthUser, articleId: string): Promise<VersionSummaryDto[]> {
    await this.assertCanView(actor, articleId);
    const versions = await this.dataSource.getRepository(ArticleVersion).find({
      where: { articleId },
      relations: { creator: true },
      order: { versionNumber: 'DESC' },
    });
    return versions.map(toVersionSummaryDto);
  }

  /** `GET /articles/:id/versions/:n`. */
  async get(
    actor: AuthUser,
    articleId: string,
    versionNumber: number,
  ): Promise<VersionDetailDto> {
    await this.assertCanView(actor, articleId);
    const version = await this.findOne(
      this.dataSource.manager,
      articleId,
      versionNumber,
    );
    if (!version) throw versionNotFound();
    return toVersionDetailDto(version);
  }

  private async assertCanView(
    actor: AuthUser,
    articleId: string,
  ): Promise<void> {
    const article = await this.dataSource
      .getRepository(Article)
      .findOne({ where: { id: articleId } });
    if (!article || !canViewVersions(actor, article)) throw articleNotFound();
  }
}
