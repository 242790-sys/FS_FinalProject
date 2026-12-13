import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, Not } from 'typeorm';
import {
  paginate,
  PaginatedResponse,
} from '../../common/dto/paginated-response.dto';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import { ArticleStatus } from '../../common/enums/article-status.enum';
import { CommentState, CommentType } from '../../common/enums/comment.enum';
import { Role } from '../../common/enums/role.enum';
import { AppException } from '../../common/exceptions/app.exception';
import { AuthUser } from '../../common/interfaces/auth-user.interface';
import {
  ActivityAction,
  EntityType,
} from '../activity-logs/activity-log.constants';
import { ActivityLogService } from '../activity-logs/activity-logs.service';
import { articleNotFound } from '../articles/article-rules';
import { Article } from '../articles/entities/article.entity';
import { NotificationsService } from '../notifications/notifications.service';
import { User } from '../users/entities/user.entity';
import { NotificationType } from '../workflow/ports/notifications.port';
import {
  canDeleteComment,
  canUseFeedback,
  commentCountDelta,
  commentNotFound,
  commentsClosed,
  invalidParent,
  parentProblem,
} from './comment-rules';
import {
  CreateCommentDto,
  ModerateCommentDto,
  ModerationQueryDto,
} from './dto/comment-input.dto';
import {
  CommentDto,
  ModerationCommentDto,
  toCommentDto,
  toModerationCommentDto,
} from './dto/comment.dto';
import { Comment } from './entities/comment.entity';

/** A top-level comment is listed unless it is DELETED with no remaining replies. */
const LISTED_TOP_LEVEL = `(c.state <> 'DELETED' OR EXISTS (
  SELECT 1 FROM comments r WHERE r.parent_id = c.id AND r.state <> 'DELETED'))`;

/**
 * FR-06. Public comments (published articles only) and the EDITORIAL feedback thread.
 * Every write that touches more than one table (comment, articles.comment_count,
 * notifications, activity log) runs in one transaction (docs/03 §5).
 */
@Injectable()
export class CommentsService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly notifications: NotificationsService,
    private readonly activityLogs: ActivityLogService,
  ) {}

  // ---------------------------------------------------------------- reads

  /** Public thread: top-level newest first (paginated), replies oldest first. */
  async listPublic(
    articleId: string,
    query: PaginationQueryDto,
  ): Promise<PaginatedResponse<CommentDto>> {
    const article = await this.dataSource
      .getRepository(Article)
      .findOne({ where: { id: articleId, status: ArticleStatus.PUBLISHED } });
    if (!article) throw articleNotFound();

    const [top, total] = await this.topLevel(articleId, CommentType.PUBLIC)
      .orderBy('c.created_at', 'DESC')
      .addOrderBy('c.id', 'DESC')
      .offset(query.skip)
      .limit(query.limit)
      .getManyAndCount();
    return paginate(
      await this.withReplies(top),
      total,
      query.page,
      query.limit,
    );
  }

  /** Editorial thread (author, editors, admins; anyone else 404): oldest first, unpaginated. */
  async listFeedback(
    actor: AuthUser,
    articleId: string,
  ): Promise<CommentDto[]> {
    await this.loadFeedbackArticle(this.dataSource.manager, actor, articleId);
    const top = await this.topLevel(articleId, CommentType.EDITORIAL)
      .orderBy('c.created_at', 'ASC')
      .addOrderBy('c.id', 'ASC')
      .getMany();
    return this.withReplies(top);
  }

  /** Recent PUBLIC comments for moderators, newest first. */
  async listForModeration(
    query: ModerationQueryDto,
  ): Promise<PaginatedResponse<ModerationCommentDto>> {
    const qb = this.dataSource
      .getRepository(Comment)
      .createQueryBuilder('c')
      .leftJoinAndSelect('c.author', 'u')
      .innerJoinAndSelect('c.article', 'a', 'a.deleted_at IS NULL')
      .leftJoinAndSelect('c.moderator', 'm')
      .where('c.type = :type', { type: CommentType.PUBLIC });
    if (query.state) {
      qb.andWhere('c.state = :state', { state: query.state });
    } else {
      qb.andWhere('c.state <> :deleted', { deleted: CommentState.DELETED });
    }
    const [rows, total] = await qb
      .orderBy('c.created_at', 'DESC')
      .addOrderBy('c.id', 'DESC')
      .offset(query.skip)
      .limit(query.limit)
      .getManyAndCount();
    return paginate(
      rows.map(toModerationCommentDto),
      total,
      query.page,
      query.limit,
    );
  }

  // --------------------------------------------------------------- writes

  /** POST /articles/:id/comments. Article must be PUBLISHED (else 409 COMMENTS_CLOSED). */
  createPublic(
    actor: AuthUser,
    articleId: string,
    dto: CreateCommentDto,
  ): Promise<CommentDto> {
    return this.dataSource.transaction(async (manager) => {
      const article = await manager
        .getRepository(Article)
        .findOne({ where: { id: articleId } });
      if (!article) throw articleNotFound();
      if (article.status !== ArticleStatus.PUBLISHED) {
        throw commentsClosed(article.status);
      }
      const parent = await this.checkParent(
        manager,
        dto.parentId,
        articleId,
        CommentType.PUBLIC,
      );
      const comment = await this.insert(
        manager,
        actor,
        articleId,
        CommentType.PUBLIC,
        dto,
      );
      // Guarded: if the article stopped being published meanwhile, nothing is written.
      // TypeORM returns `[rows, affectedCount]` for UPDATE … RETURNING.
      const [bumped] = await manager.query<[unknown[], number]>(
        `UPDATE articles SET comment_count = comment_count + 1
          WHERE id = $1 AND status = 'PUBLISHED' AND deleted_at IS NULL
          RETURNING id`,
        [articleId],
      );
      if (!bumped.length) throw commentsClosed(ArticleStatus.DRAFT);

      const link = `/article/${article.slug}#comment-${comment.id}`;
      await this.notifyThread(manager, actor, {
        article,
        parent,
        others: [article.authorId],
        newTitle: `New comment on ${article.title}`,
        replyTitle: `${await this.nameOf(manager, actor.id)} replied to your comment on ${article.title}`,
        linkFor: () => link,
      });
      return this.reload(manager, comment.id);
    });
  }

  /** POST /articles/:id/feedback. Any non-deleted status; notifies the other party. */
  createFeedback(
    actor: AuthUser,
    articleId: string,
    dto: CreateCommentDto,
  ): Promise<CommentDto> {
    return this.dataSource.transaction(async (manager) => {
      const article = await this.loadFeedbackArticle(manager, actor, articleId);
      const parent = await this.checkParent(
        manager,
        dto.parentId,
        articleId,
        CommentType.EDITORIAL,
      );
      const comment = await this.insert(
        manager,
        actor,
        articleId,
        CommentType.EDITORIAL,
        dto,
      );

      const others =
        actor.id === article.authorId
          ? await this.editorsOf(manager, article.id)
          : [article.authorId];
      const name = await this.nameOf(manager, actor.id);
      await this.notifyThread(manager, actor, {
        article,
        parent,
        others,
        newTitle: `New feedback on ${article.title}`,
        replyTitle: `${name} replied to your feedback on ${article.title}`,
        linkFor: (recipientId) =>
          recipientId === article.authorId
            ? `/write/${article.id}`
            : `/editor/review/${article.id}`,
      });
      return this.reload(manager, comment.id);
    });
  }

  /** DELETE /comments/:id: own comment, or any for editors/admins. Soft delete. */
  async remove(actor: AuthUser, id: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const comment = await this.lockComment(manager, id);
      const article = await manager
        .getRepository(Article)
        .findOne({ where: { id: comment.articleId } });
      if (!article) throw commentNotFound();
      if (
        comment.type === CommentType.EDITORIAL &&
        !canUseFeedback(actor, article)
      ) {
        throw commentNotFound();
      }
      if (!canDeleteComment(actor, comment)) {
        throw new AppException(
          HttpStatus.FORBIDDEN,
          'FORBIDDEN',
          'You can only delete your own comments.',
        );
      }

      await manager
        .createQueryBuilder()
        .update(Comment)
        .set({ state: CommentState.DELETED })
        .where('id = :id', { id })
        .execute();
      await this.adjustCount(
        manager,
        comment.articleId,
        commentCountDelta(comment.type, comment.state, CommentState.DELETED),
      );
      await this.activityLogs.record(
        {
          actorId: actor.id,
          action: ActivityAction.COMMENT_DELETED,
          entityType: EntityType.COMMENT,
          entityId: id,
          metadata: {
            articleId: comment.articleId,
            type: comment.type,
            from: comment.state,
            to: CommentState.DELETED,
            own: comment.authorId === actor.id,
          },
        },
        manager,
      );
    });
  }

  /** PATCH /comments/:id/moderate (E A): hide or restore a PUBLIC comment. */
  moderate(
    actor: AuthUser,
    id: string,
    dto: ModerateCommentDto,
  ): Promise<ModerationCommentDto> {
    return this.dataSource.transaction(async (manager) => {
      const comment = await this.lockComment(manager, id);
      if (comment.type !== CommentType.PUBLIC) {
        throw new AppException(
          HttpStatus.CONFLICT,
          'CONFLICT',
          'Only public comments can be hidden or restored.',
        );
      }
      if (comment.state !== dto.state) {
        await manager
          .createQueryBuilder()
          .update(Comment)
          .set({
            state: dto.state,
            moderatedBy: actor.id,
            moderatedAt: () => 'now()',
          })
          .where('id = :id', { id })
          .execute();
        await this.adjustCount(
          manager,
          comment.articleId,
          commentCountDelta(comment.type, comment.state, dto.state),
        );
        await this.activityLogs.record(
          {
            actorId: actor.id,
            action:
              dto.state === CommentState.HIDDEN
                ? ActivityAction.COMMENT_HIDDEN
                : ActivityAction.COMMENT_RESTORED,
            entityType: EntityType.COMMENT,
            entityId: id,
            metadata: {
              articleId: comment.articleId,
              from: comment.state,
              to: dto.state,
            },
          },
          manager,
        );
      }
      const row = await manager.getRepository(Comment).findOneOrFail({
        where: { id },
        relations: { author: true, article: true, moderator: true },
        withDeleted: true,
      });
      return toModerationCommentDto(row);
    });
  }

  // ------------------------------------------------------------ internals

  private topLevel(articleId: string, type: CommentType) {
    return this.dataSource
      .getRepository(Comment)
      .createQueryBuilder('c')
      .leftJoinAndSelect('c.author', 'u')
      .where('c.article_id = :articleId AND c.type = :type', {
        articleId,
        type,
      })
      .andWhere('c.parent_id IS NULL')
      .andWhere(LISTED_TOP_LEVEL);
  }

  /** Attaches non-deleted replies, oldest first. */
  private async withReplies(top: Comment[]): Promise<CommentDto[]> {
    if (!top.length) return [];
    const replies = await this.dataSource.getRepository(Comment).find({
      where: {
        parentId: In(top.map((c) => c.id)),
        state: Not(CommentState.DELETED),
      },
      relations: { author: true },
      order: { createdAt: 'ASC', id: 'ASC' },
    });
    const byParent = new Map<string, Comment[]>();
    for (const r of replies) {
      const list = byParent.get(r.parentId!) ?? [];
      list.push(r);
      byParent.set(r.parentId!, list);
    }
    return top.map((c) => toCommentDto(c, byParent.get(c.id) ?? []));
  }

  /** Article for the EDITORIAL thread: 404 if missing, deleted or not the caller's to see. */
  private async loadFeedbackArticle(
    manager: EntityManager,
    actor: AuthUser,
    articleId: string,
  ): Promise<Article> {
    const article = await manager
      .getRepository(Article)
      .findOne({ where: { id: articleId } });
    if (!article || !canUseFeedback(actor, article)) throw articleNotFound();
    return article;
  }

  private async checkParent(
    manager: EntityManager,
    parentId: string | undefined,
    articleId: string,
    type: CommentType,
  ): Promise<Comment | null> {
    if (!parentId) return null;
    const parent = await manager.getRepository(Comment).findOne({
      where: { id: parentId },
      lock: { mode: 'pessimistic_read' },
    });
    const problem = parentProblem(parent, articleId, type);
    if (problem) throw invalidParent(problem);
    return parent;
  }

  private insert(
    manager: EntityManager,
    actor: AuthUser,
    articleId: string,
    type: CommentType,
    dto: CreateCommentDto,
  ): Promise<Comment> {
    const repo = manager.getRepository(Comment);
    return repo.save(
      repo.create({
        articleId,
        authorId: actor.id,
        parentId: dto.parentId ?? null,
        type,
        body: dto.body,
        state: CommentState.VISIBLE,
      }),
    );
  }

  private async reload(
    manager: EntityManager,
    id: string,
  ): Promise<CommentDto> {
    const row = await manager
      .getRepository(Comment)
      .findOneOrFail({ where: { id }, relations: { author: true } });
    return toCommentDto(row);
  }

  /** Locks a non-deleted comment for update; 404 otherwise. */
  private async lockComment(
    manager: EntityManager,
    id: string,
  ): Promise<Comment> {
    const comment = await manager.getRepository(Comment).findOne({
      where: { id },
      lock: { mode: 'pessimistic_write' },
    });
    if (!comment || comment.state === CommentState.DELETED) {
      throw commentNotFound();
    }
    return comment;
  }

  /** Raw SQL so articles.updated_at (an edit timestamp) is not touched. */
  private async adjustCount(
    manager: EntityManager,
    articleId: string,
    delta: number,
  ): Promise<void> {
    if (delta === 0) return;
    await manager.query(
      `UPDATE articles SET comment_count = comment_count + $2 WHERE id = $1`,
      [articleId, delta],
    );
  }

  /**
   * The parent's author gets COMMENT_REPLY; everyone in `others` (minus the parent's author)
   * gets NEW_COMMENT. The actor never gets either.
   */
  private async notifyThread(
    manager: EntityManager,
    actor: AuthUser,
    opts: {
      article: Article;
      parent: Comment | null;
      others: string[];
      newTitle: string;
      replyTitle: string;
      linkFor: (recipientId: string) => string;
    },
  ): Promise<void> {
    const send = async (
      ids: string[],
      type: NotificationType,
      title: string,
    ) => {
      const byLink = new Map<string, string[]>();
      for (const id of ids) {
        const link = opts.linkFor(id);
        byLink.set(link, [...(byLink.get(link) ?? []), id]);
      }
      for (const [link, recipientIds] of byLink) {
        await this.notifications.notify(manager, {
          actorId: actor.id,
          recipientIds,
          type,
          title,
          link,
          articleId: opts.article.id,
        });
      }
    };

    const replyTo = opts.parent?.authorId ?? null;
    if (replyTo) await send([replyTo], 'COMMENT_REPLY', opts.replyTitle);
    await send(
      opts.others.filter((id) => id !== replyTo),
      'NEW_COMMENT',
      opts.newTitle,
    );
  }

  /**
   * Editors/admins involved with an article: reviewers who decided on it, editors who
   * opened it for review, and staff who already wrote in its feedback thread. Active only.
   */
  private async editorsOf(
    manager: EntityManager,
    articleId: string,
  ): Promise<string[]> {
    const rows: { id: string }[] = await manager.query(
      `SELECT u.id FROM users u
        WHERE u.is_active AND u.role IN ($2, $3) AND u.id IN (
          SELECT reviewer_id FROM article_reviews WHERE article_id = $1
          UNION
          SELECT actor_id FROM activity_logs
           WHERE entity_type = 'ARTICLE' AND entity_id = $1 AND action = 'REVIEW_STARTED'
          UNION
          SELECT author_id FROM comments WHERE article_id = $1 AND type = 'EDITORIAL')
        ORDER BY u.id`,
      [articleId, Role.EDITOR, Role.ADMIN],
    );
    return rows.map((r) => r.id);
  }

  private async nameOf(
    manager: EntityManager,
    userId: string,
  ): Promise<string> {
    const user = await manager
      .getRepository(User)
      .findOne({ where: { id: userId } });
    return user?.name ?? 'Someone';
  }
}
