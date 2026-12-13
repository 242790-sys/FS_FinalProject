import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, Not } from 'typeorm';
import {
  paginate,
  PaginatedResponse,
} from '../../common/dto/paginated-response.dto';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import { ArticleStatus } from '../../common/enums/article-status.enum';
import { ReviewDecision } from '../../common/enums/review-decision.enum';
import { Role } from '../../common/enums/role.enum';
import { AuthUser } from '../../common/interfaces/auth-user.interface';
import {
  ActivityAction,
  EntityType,
} from '../activity-logs/activity-log.constants';
import { ActivityLogService } from '../activity-logs/activity-logs.service';
import { articleNotFound } from '../articles/article-rules';
import {
  ArticleDetailDto,
  toArticleSummaryDto,
} from '../articles/dto/article.dto';
import { Article } from '../articles/entities/article.entity';
import { User } from '../users/entities/user.entity';
import { NotificationsPort } from '../workflow/ports/notifications.port';
import { assertTransitionAllowed } from '../workflow/transitions';
import { WorkflowService } from '../workflow/workflow.service';
import { ReviewDecisionDto } from './dto/review-decision.dto';
import {
  PublishQueueItemDto,
  ReviewDto,
  ReviewQueueItemDto,
  ReviewStartDto,
  toReviewDto,
  UserRefDto,
} from './dto/review.dto';
import { ArticleReview } from './entities/article-review.entity';

const LIST_RELATIONS = { author: true, category: true, tags: true } as const;

export const DECISION_ACTION = {
  [ReviewDecision.APPROVED]: 'APPROVE',
  [ReviewDecision.CHANGES_REQUESTED]: 'REQUEST_CHANGES',
  [ReviewDecision.REJECTED]: 'REJECT',
} as const;

/** Thin layer over WorkflowService plus the read models for the editor screens. */
@Injectable()
export class ReviewsService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly workflow: WorkflowService,
    private readonly activityLogs: ActivityLogService,
    private readonly notifications: NotificationsPort,
  ) {}

  // ---------------------------------------------------------- transitions

  submit(actor: AuthUser, id: string): Promise<ArticleDetailDto> {
    return this.workflow.transition(id, 'SUBMIT', actor);
  }

  decide(
    actor: AuthUser,
    id: string,
    dto: ReviewDecisionDto,
  ): Promise<ArticleDetailDto> {
    return this.workflow.transition(id, DECISION_ACTION[dto.decision], actor, {
      feedback: dto.feedback ?? null,
      publish: dto.publish ?? false,
    });
  }

  publish(actor: AuthUser, id: string): Promise<ArticleDetailDto> {
    return this.workflow.transition(id, 'PUBLISH', actor);
  }

  /**
   * Editor opened the review workspace. No status change. Records the reviewer
   * (REVIEW_STARTED log, `metadata.reviewer_id`) and notifies the author once per review
   * round (a round starts at `submitted_at`). Re-opening by the same editor is a no-op.
   */
  async startReview(actor: AuthUser, id: string): Promise<ReviewStartDto> {
    return this.dataSource.transaction(async (manager) => {
      const article = await manager.getRepository(Article).findOne({
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!article) throw articleNotFound();
      // Same role / not-author / UNDER_REVIEW checks as a decision.
      assertTransitionAllowed('APPROVE', actor, article);

      const starts: { actor_id: string | null; created_at: Date }[] =
        await manager.query(
          `SELECT l.actor_id, l.created_at
             FROM activity_logs l
            WHERE l.entity_type = $2 AND l.entity_id = $1 AND l.action = $3
              AND l.created_at >= (SELECT coalesce(submitted_at, '-infinity')
                                     FROM articles WHERE id = $1)
            ORDER BY l.created_at DESC, l.id DESC`,
          [id, EntityType.ARTICLE, ActivityAction.REVIEW_STARTED],
        );
      const me = await manager
        .getRepository(User)
        .findOneOrFail({ where: { id: actor.id } });
      const reviewingBy: UserRefDto = { id: me.id, name: me.name };

      if (starts[0]?.actor_id === actor.id) {
        return {
          articleId: id,
          reviewingBy,
          startedAt: starts[0].created_at,
          authorNotified: false,
        };
      }

      const firstThisRound = starts.length === 0;
      const log = await this.activityLogs.record(
        {
          actorId: actor.id,
          action: ActivityAction.REVIEW_STARTED,
          entityType: EntityType.ARTICLE,
          entityId: id,
          metadata: { reviewer_id: actor.id, title: article.title },
        },
        manager,
      );
      if (firstThisRound) {
        await this.notifications.notify(manager, {
          actorId: actor.id,
          recipientIds: [article.authorId],
          type: 'REVIEW_STARTED',
          title: `An editor is reviewing ${article.title}`.slice(0, 140),
          link: `/write/${id}`,
          articleId: id,
        });
      }
      return {
        articleId: id,
        reviewingBy,
        startedAt: log.createdAt,
        authorNotified: firstThisRound,
      };
    });
  }

  // ---------------------------------------------------------------- reads

  /** UNDER_REVIEW, oldest submission first, never the caller's own articles. */
  async queue(
    actor: AuthUser,
    query: PaginationQueryDto,
  ): Promise<PaginatedResponse<ReviewQueueItemDto>> {
    const [rows, total] = await this.dataSource
      .getRepository(Article)
      .findAndCount({
        where: { status: ArticleStatus.UNDER_REVIEW, authorId: Not(actor.id) },
        relations: LIST_RELATIONS,
        order: { submittedAt: 'ASC', id: 'ASC' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      });
    const reviewers = await this.currentReviewers(rows.map((r) => r.id));
    return paginate(
      rows.map((a) => ({
        ...toArticleSummaryDto(a),
        reviewingBy: reviewers.get(a.id) ?? null,
      })),
      total,
      query.page,
      query.limit,
    );
  }

  /** APPROVED articles waiting to go live, oldest approval first. */
  async publishQueue(
    query: PaginationQueryDto,
  ): Promise<PaginatedResponse<PublishQueueItemDto>> {
    const [rows, total] = await this.dataSource
      .getRepository(Article)
      .findAndCount({
        where: { status: ArticleStatus.APPROVED },
        relations: LIST_RELATIONS,
        order: { approvedAt: 'ASC', id: 'ASC' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      });
    const approvers = await this.latestApprovers(rows.map((r) => r.id));
    return paginate(
      rows.map((a) => ({
        ...toArticleSummaryDto(a),
        approvedBy: approvers.get(a.id) ?? null,
      })),
      total,
      query.page,
      query.limit,
    );
  }

  /** Review timeline, newest first: the author, editors and admins (others 404). */
  async history(actor: AuthUser, id: string): Promise<ReviewDto[]> {
    const article = await this.dataSource
      .getRepository(Article)
      .findOne({ where: { id } });
    const allowed =
      article &&
      (article.authorId === actor.id ||
        actor.role === Role.EDITOR ||
        actor.role === Role.ADMIN);
    if (!allowed) throw articleNotFound();

    const reviews = await this.dataSource.getRepository(ArticleReview).find({
      where: { articleId: id },
      relations: { reviewer: true },
      order: { createdAt: 'DESC', id: 'DESC' },
    });
    return reviews.map(toReviewDto);
  }

  // -------------------------------------------------------------- helpers

  /** Latest REVIEW_STARTED actor per article within its current review round. */
  private async currentReviewers(
    ids: string[],
  ): Promise<Map<string, UserRefDto>> {
    if (!ids.length) return new Map();
    const rows: { article_id: string; id: string; name: string }[] =
      await this.dataSource.query(
        `SELECT DISTINCT ON (l.entity_id) l.entity_id AS article_id, u.id, u.name
           FROM activity_logs l
           JOIN articles a ON a.id = l.entity_id
           JOIN users u ON u.id = l.actor_id
          WHERE l.action = $2 AND l.entity_type = $3
            AND l.entity_id = ANY($1::uuid[])
            AND l.created_at >= coalesce(a.submitted_at, '-infinity')
          ORDER BY l.entity_id, l.created_at DESC, l.id DESC`,
        [ids, ActivityAction.REVIEW_STARTED, EntityType.ARTICLE],
      );
    return new Map(rows.map((r) => [r.article_id, { id: r.id, name: r.name }]));
  }

  private async latestApprovers(
    ids: string[],
  ): Promise<Map<string, UserRefDto>> {
    if (!ids.length) return new Map();
    const rows: { article_id: string; id: string; name: string }[] =
      await this.dataSource.query(
        `SELECT DISTINCT ON (r.article_id) r.article_id, u.id, u.name
           FROM article_reviews r
           JOIN users u ON u.id = r.reviewer_id
          WHERE r.article_id = ANY($1::uuid[]) AND r.decision = 'APPROVED'
          ORDER BY r.article_id, r.created_at DESC, r.id DESC`,
        [ids],
      );
    return new Map(rows.map((r) => [r.article_id, { id: r.id, name: r.name }]));
  }
}
