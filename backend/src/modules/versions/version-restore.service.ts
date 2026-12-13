import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { AppException } from '../../common/exceptions/app.exception';
import { AuthUser } from '../../common/interfaces/auth-user.interface';
import {
  ActivityAction,
  EntityType,
} from '../activity-logs/activity-log.constants';
import { ActivityLogService } from '../activity-logs/activity-logs.service';
import { buildArticleContent } from '../articles/article-content';
import { articleNotFound } from '../articles/article-rules';
import {
  ArticleDetailDto,
  toArticleDetailDto,
} from '../articles/dto/article.dto';
import { Article } from '../articles/entities/article.entity';
import { Category } from '../categories/entities/category.entity';
import { normalizeTag, NormalizedTag } from '../tags/tag-normalize';
import { TagsService } from '../tags/tags.service';
import { WorkflowService } from '../workflow/workflow.service';
import { assertCanRestore, versionNotFound } from './version-rules';
import { VersionsService } from './versions.service';

const FULL_RELATIONS = { author: true, category: true, tags: true } as const;

/** Snapshot tag slugs back to tags; a slug normalises to itself, odd values are skipped. */
function tagsFromSlugs(slugs: readonly string[]): NormalizedTag[] {
  const bySlug = new Map<string, NormalizedTag>();
  for (const slug of slugs) {
    const tag = normalizeTag(slug);
    if (tag && !bySlug.has(tag.slug)) bySlug.set(tag.slug, tag);
  }
  return [...bySlug.values()];
}

/**
 * FR-05.4: copy a snapshot back into `articles` (+ `article_tags`), record a RESTORE
 * version and log it, all in one transaction (docs/03 §5 "Restore version"). History is
 * never rewritten: the restore is itself a new version.
 */
@Injectable()
export class VersionRestoreService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly versions: VersionsService,
    private readonly tags: TagsService,
    private readonly workflow: WorkflowService,
    private readonly activityLogs: ActivityLogService,
  ) {}

  async restore(
    actor: AuthUser,
    articleId: string,
    versionNumber: number,
  ): Promise<ArticleDetailDto> {
    await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(Article);
      const article = await repo.findOne({
        where: { id: articleId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!article) throw articleNotFound();
      assertCanRestore(actor, article);

      const version = await this.versions.findOne(
        manager,
        articleId,
        versionNumber,
      );
      if (!version) throw versionNotFound();

      const from = article.status;
      const categoryId = await this.existingCategory(
        manager,
        version.categoryId,
      );
      const result = await repo
        .createQueryBuilder()
        .update(Article)
        .set({
          title: version.title,
          excerpt: version.excerpt,
          categoryId,
          ...buildArticleContent(version.bodyHtml),
          updatedAt: () => 'now()',
        })
        .where('id = :id AND status = :from AND deleted_at IS NULL', {
          id: articleId,
          from,
        })
        .execute();
      if (!result.affected) {
        throw new AppException(
          HttpStatus.CONFLICT,
          'CONFLICT',
          'This article changed while you were restoring. Reload it and try again.',
        );
      }
      await this.tags.replaceArticleTags(
        articleId,
        tagsFromSlugs(version.tagSlugs),
        manager,
      );

      // T6 applies to the author's own restore (it is a content edit). An admin restoring
      // someone else's article leaves the status for the author to move on.
      const to =
        article.authorId === actor.id
          ? await this.workflow.reopenOnEditWithin(manager, article, actor)
          : from;

      const newVersion = await this.versions.snapshot(
        manager,
        article,
        'RESTORE',
        actor.id,
        versionNumber,
      );
      await this.activityLogs.record(
        {
          actorId: actor.id,
          action: ActivityAction.ARTICLE_VERSION_RESTORED,
          entityType: EntityType.ARTICLE,
          entityId: articleId,
          metadata: {
            from: versionNumber,
            to: newVersion,
            ...(to !== from ? { statusFrom: from, statusTo: to } : {}),
          },
        },
        manager,
      );
    });

    const updated = await this.dataSource
      .getRepository(Article)
      .findOne({ where: { id: articleId }, relations: FULL_RELATIONS });
    if (!updated) throw articleNotFound();
    return toArticleDetailDto(updated);
  }

  /** A snapshot's category may have been deleted since (FK SET NULL, or gone now). */
  private async existingCategory(
    manager: EntityManager,
    id: string | null,
  ): Promise<string | null> {
    if (!id) return null;
    const exists = await manager
      .getRepository(Category)
      .exists({ where: { id } });
    return exists ? id : null;
  }
}
