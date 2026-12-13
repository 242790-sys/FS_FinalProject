import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { QueryDeepPartialEntity } from 'typeorm/query-builder/QueryPartialEntity';
import { ArticleStatus } from '../../common/enums/article-status.enum';
import { ReviewDecision } from '../../common/enums/review-decision.enum';
import { Role } from '../../common/enums/role.enum';
import { AppException } from '../../common/exceptions/app.exception';
import { AuthUser } from '../../common/interfaces/auth-user.interface';
import {
  ActivityAction,
  EntityType,
} from '../activity-logs/activity-log.constants';
import { ActivityLogService } from '../activity-logs/activity-logs.service';
import { articleNotFound } from '../articles/article-rules';
import {
  ArticleDetailDto,
  toArticleDetailDto,
} from '../articles/dto/article.dto';
import { Article } from '../articles/entities/article.entity';
import { ArticleReview } from '../reviews/entities/article-review.entity';
import { AiSuggestPort, SubmitClassification } from './ports/ai-suggest.port';
import {
  NotificationsPort,
  WorkflowNotificationType,
} from './ports/notifications.port';
import { VersionsPort } from './ports/versions.port';
import { baseSlug, uniqueSlug } from './slug';
import {
  articleIncomplete,
  assertTransitionAllowed,
  invalidTransition,
  submitProblems,
  TransitionPayload,
  TRANSITIONS,
  WorkflowAction,
} from './transitions';

export interface WorkflowPayload extends TransitionPayload {
  /** Only with APPROVE: also publish in the same transaction (T8). */
  publish?: boolean;
}

/** Actions reachable through the HTTP API (REOPEN_ON_EDIT happens on content save). */
export type ApiWorkflowAction = Exclude<WorkflowAction, 'REOPEN_ON_EDIT'>;

const FULL_RELATIONS = { author: true, category: true, tags: true } as const;
const NOTIFICATION_TITLE_MAX = 140;

const REVIEW_ACTIONS: Partial<
  Record<
    WorkflowAction,
    {
      decision: ReviewDecision;
      log: ActivityAction;
      notify: WorkflowNotificationType;
      title: string;
    }
  >
> = {
  APPROVE: {
    decision: ReviewDecision.APPROVED,
    log: ActivityAction.ARTICLE_APPROVED,
    notify: 'APPROVED',
    title: 'Approved: ',
  },
  REQUEST_CHANGES: {
    decision: ReviewDecision.CHANGES_REQUESTED,
    log: ActivityAction.ARTICLE_CHANGES_REQUESTED,
    notify: 'CHANGES_REQUESTED',
    title: 'Changes requested: ',
  },
  REJECT: {
    decision: ReviewDecision.REJECTED,
    log: ActivityAction.ARTICLE_REJECTED,
    notify: 'REJECTED',
    title: 'Not accepted: ',
  },
};

function notificationTitle(prefix: string, articleTitle: string): string {
  const full = `${prefix}${articleTitle}`;
  return full.length <= NOTIFICATION_TITLE_MAX
    ? full
    : `${full.slice(0, NOTIFICATION_TITLE_MAX - 1)}…`;
}

/**
 * The only writer of `articles.status` (AGENTS.md rule 1). Each transition checks role,
 * ownership, current status and payload (transitions.ts), then runs a guarded
 * `UPDATE … WHERE status = :from` and all side effects in ONE transaction.
 */
@Injectable()
export class WorkflowService {
  private readonly logger = new Logger(WorkflowService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly activityLogs: ActivityLogService,
    private readonly notifications: NotificationsPort,
    private readonly versions: VersionsPort,
    private readonly ai: AiSuggestPort,
  ) {}

  /**
   * `transition(articleId, action, actor, payload)` from docs/05 §4. Returns the updated
   * article. `payload.publish` with APPROVE performs T3 + T7 together (T8).
   */
  async transition(
    articleId: string,
    action: ApiWorkflowAction,
    actor: AuthUser,
    payload: WorkflowPayload = {},
  ): Promise<ArticleDetailDto> {
    const article = await this.dataSource
      .getRepository(Article)
      .findOne({ where: { id: articleId } });
    if (!article) throw articleNotFound();

    assertTransitionAllowed(action, actor, article, payload);
    if (payload.publish && action !== 'APPROVE') {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'VALIDATION_ERROR',
        'Only an approval can publish at the same time.',
        [
          {
            field: 'publish',
            message: 'publish is only allowed with APPROVED.',
          },
        ],
      );
    }

    let classification: SubmitClassification | null = null;
    if (action === 'SUBMIT') {
      const tagCount = await this.countTags(articleId, this.dataSource.manager);
      const problems = submitProblems({ ...article, tagCount });
      if (problems.length) throw articleIncomplete(problems);
      classification = await this.classifySafely(article);
    }

    await this.dataSource.transaction(async (manager) => {
      await this.apply(
        manager,
        article,
        action,
        actor,
        payload,
        classification,
      );
      if (action === 'APPROVE' && payload.publish) {
        const approved = { ...article, status: ArticleStatus.APPROVED };
        assertTransitionAllowed('PUBLISH', actor, approved);
        await this.apply(manager, approved, 'PUBLISH', actor, {}, null);
      }
    });

    if (action === 'PUBLISH' || (action === 'APPROVE' && payload.publish)) {
      this.notifyPublished(articleId);
    }

    const updated = await this.dataSource.getRepository(Article).findOne({
      where: { id: articleId },
      relations: FULL_RELATIONS,
    });
    if (!updated) throw articleNotFound();
    return toArticleDetailDto(updated);
  }

  /** Post-commit, fire-and-forget (AI related-articles index). Never affects the response. */
  private notifyPublished(articleId: string): void {
    try {
      this.ai.onPublished?.(articleId);
    } catch (error) {
      this.logger.warn(
        `Post-publish AI hook failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  /**
   * T6 inside the caller's transaction (ArticlesService.update): an author's content save
   * moves CHANGES_REQUESTED back to DRAFT. No-op for any other status. Returns the new status.
   */
  async reopenOnEditWithin(
    manager: EntityManager,
    article: Article,
    actor: AuthUser,
  ): Promise<ArticleStatus> {
    if (article.status !== ArticleStatus.CHANGES_REQUESTED) {
      return article.status;
    }
    assertTransitionAllowed('REOPEN_ON_EDIT', actor, article);
    await this.apply(manager, article, 'REOPEN_ON_EDIT', actor, {}, null);
    return TRANSITIONS.REOPEN_ON_EDIT.to;
  }

  // ------------------------------------------------------------ internals

  /** Guarded status write + side effects for one rule, using the transaction's manager. */
  private async apply(
    manager: EntityManager,
    article: Article,
    action: WorkflowAction,
    actor: AuthUser,
    payload: TransitionPayload,
    classification: SubmitClassification | null,
  ): Promise<void> {
    const from = article.status;
    const to = TRANSITIONS[action].to;
    const extra: QueryDeepPartialEntity<Article> = {};

    if (action === 'SUBMIT') extra.submittedAt = () => 'now()';
    if (action === 'APPROVE') extra.approvedAt = () => 'now()';
    if (action === 'PUBLISH') {
      extra.slug = article.slug ?? (await this.allocateSlug(manager, article));
      extra.publishedAt = () => 'now()';
      extra.publishedBy = actor.id;
    }

    await this.guardedUpdate(manager, article.id, action, from, to, extra);
    const current = await manager
      .getRepository(Article)
      .findOneOrFail({ where: { id: article.id } });
    const base = { actorId: actor.id, entityType: EntityType.ARTICLE };
    const metadata = { from, to, title: current.title };

    switch (action) {
      case 'SUBMIT':
        await this.versions.snapshot(manager, current, 'SUBMIT', actor.id);
        await this.ai.recordOnSubmit(
          manager,
          current,
          actor.id,
          classification,
        );
        await this.notifications.notify(manager, {
          actorId: actor.id,
          role: Role.EDITOR,
          excludeIds: [actor.id],
          type: 'NEW_SUBMISSION',
          title: notificationTitle('New submission: ', current.title),
          link: `/editor/review/${current.id}`,
          articleId: current.id,
        });
        await this.activityLogs.record(
          {
            ...base,
            action: ActivityAction.ARTICLE_SUBMITTED,
            entityId: current.id,
            metadata,
          },
          manager,
        );
        return;

      case 'APPROVE':
      case 'REQUEST_CHANGES':
      case 'REJECT': {
        const spec = REVIEW_ACTIONS[action]!;
        const feedback = payload.feedback?.trim() || null;
        const review = await manager.getRepository(ArticleReview).save(
          manager.getRepository(ArticleReview).create({
            articleId: current.id,
            reviewerId: actor.id,
            versionNumber: current.currentVersion,
            decision: spec.decision,
            feedback,
          }),
        );
        await this.notifications.notify(manager, {
          actorId: actor.id,
          recipientIds: [current.authorId],
          type: spec.notify,
          title: notificationTitle(spec.title, current.title),
          link: `/write/${current.id}`,
          articleId: current.id,
        });
        await this.activityLogs.record(
          {
            ...base,
            action: spec.log,
            entityId: current.id,
            metadata: {
              ...metadata,
              reviewId: review.id,
              decision: spec.decision,
              versionNumber: current.currentVersion,
            },
          },
          manager,
        );
        return;
      }

      case 'PUBLISH':
        await this.versions.snapshot(manager, current, 'PUBLISH', actor.id);
        await this.notifications.notify(manager, {
          actorId: actor.id,
          recipientIds: [current.authorId],
          type: 'PUBLISHED',
          title: notificationTitle('Published: ', current.title),
          link: `/article/${current.slug}`,
          articleId: current.id,
        });
        await this.activityLogs.record(
          {
            ...base,
            action: ActivityAction.ARTICLE_PUBLISHED,
            entityId: current.id,
            metadata: { ...metadata, slug: current.slug },
          },
          manager,
        );
        return;

      case 'REOPEN_ON_EDIT':
        await this.activityLogs.record(
          {
            ...base,
            action: ActivityAction.ARTICLE_REOPENED,
            entityId: current.id,
            metadata,
          },
          manager,
        );
        return;
    }
  }

  /**
   * `UPDATE articles SET status = :to … WHERE id = :id AND status = :from`. Zero rows means a
   * concurrent transition won: 409 INVALID_TRANSITION naming the status it is in now.
   */
  private async guardedUpdate(
    manager: EntityManager,
    id: string,
    action: WorkflowAction,
    from: ArticleStatus,
    to: ArticleStatus,
    extra: QueryDeepPartialEntity<Article>,
  ): Promise<void> {
    const result = await manager
      .createQueryBuilder()
      .update(Article)
      .set({ ...extra, status: to, updatedAt: () => 'now()' })
      .where('id = :id AND status = :from AND deleted_at IS NULL', { id, from })
      .execute();
    if (result.affected) return;

    const now = await manager.getRepository(Article).findOne({ where: { id } });
    if (!now) throw articleNotFound();
    throw invalidTransition(action, now.status);
  }

  /** Unique slug from the title; serialised with an advisory lock so two publishes can't clash. */
  private async allocateSlug(
    manager: EntityManager,
    article: Article,
  ): Promise<string> {
    await manager.query(
      `SELECT pg_advisory_xact_lock(hashtext('sonder:article-slug'))`,
    );
    const base = baseSlug(article.title);
    const rows: { slug: string }[] = await manager.query(
      `SELECT slug FROM articles WHERE slug = $1 OR slug LIKE $2`,
      [base, `${base}-%`],
    );
    return uniqueSlug(base, new Set(rows.map((r) => r.slug)));
  }

  private async countTags(
    articleId: string,
    manager: EntityManager,
  ): Promise<number> {
    const rows: { n: number }[] = await manager.query(
      'SELECT count(*)::int AS n FROM article_tags WHERE article_id = $1',
      [articleId],
    );
    return rows[0]?.n ?? 0;
  }

  /** M6 hook (AiSuggestPortAdapter), before the transaction; failure never blocks a submit (NFR-09). */
  private async classifySafely(
    article: Article,
  ): Promise<SubmitClassification | null> {
    try {
      return await this.ai.classifyOnSubmit(article);
    } catch (error) {
      this.logger.warn(
        `AI classification failed on submit: ${error instanceof Error ? error.message : String(error)}`,
      );
      return null;
    }
  }
}
