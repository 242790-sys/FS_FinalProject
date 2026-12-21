import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, IsNull, Not } from 'typeorm';
import {
  paginate,
  PaginatedResponse,
} from '../../common/dto/paginated-response.dto';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import { CommentState, CommentType } from '../../common/enums/comment.enum';
import { AuthUser } from '../../common/interfaces/auth-user.interface';
import {
  ActivityAction,
  EntityType,
} from '../activity-logs/activity-log.constants';
import { ActivityLogService } from '../activity-logs/activity-logs.service';
import {
  commentNotFound,
  invalidParent,
  parentProblem,
} from '../comments/comment-rules';
import { CreateCommentDto } from '../comments/dto/comment-input.dto';
import { NotificationsService } from '../notifications/notifications.service';
import { User } from '../users/entities/user.entity';
import { accessTo, assertTakesPart, CommunityAccess } from './community-access';
import { CommunityPostsService } from './community-posts.service';
import {
  communityForbidden,
  DUPLICATE_WINDOW,
  postNotFound,
  removedByModerator,
} from './community-rules';
import { CommunityMemberStatus } from './community.enums';
import { CommunityCommentDto } from './dto/community-post.dto';
import { CommunityComment } from './entities/community-comment.entity';
import { CommunityMember } from './entities/community-member.entity';
import { CommunityPost } from './entities/community-post.entity';
import { Community } from './entities/community.entity';

const { VISIBLE, HIDDEN, DELETED } = CommentState;

/** A top-level comment is listed unless it is DELETED with no remaining replies. */
const LISTED_TOP_LEVEL = `(c.state <> 'DELETED' OR EXISTS (
  SELECT 1 FROM community_comments r WHERE r.parent_id = c.id AND r.state <> 'DELETED'))`;

/**
 * Comments on community posts (FR-13). Same behaviour as article comments, in their own
 * tables and with community rights. Writes lock the community first, like every other one.
 */
@Injectable()
export class CommunityCommentsService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly posts: CommunityPostsService,
    private readonly notifications: NotificationsService,
    private readonly activityLogs: ActivityLogService,
  ) {}

  /** Top-level comments newest first, each with its replies oldest first. */
  async list(
    viewer: AuthUser | undefined,
    postId: string,
    query: PaginationQueryDto,
  ): Promise<PaginatedResponse<CommunityCommentDto>> {
    const { manager } = this.dataSource;
    const post = await manager.findOne(CommunityPost, {
      where: { id: postId, state: Not(DELETED) },
      relations: { community: true },
    });
    if (!post?.community) throw postNotFound();
    const access = await accessTo(manager, post.community, viewer);
    // The discussion under a removed post goes with it, except for moderators.
    if (!access.read || (post.state === HIDDEN && !access.moderate)) {
      throw postNotFound();
    }

    const [top, total] = await manager
      .createQueryBuilder(CommunityComment, 'c')
      .innerJoinAndSelect('c.author', 'u')
      .where({ postId, parentId: IsNull() })
      .andWhere(LISTED_TOP_LEVEL)
      .orderBy('c.createdAt', 'DESC')
      .addOrderBy('c.id', 'DESC')
      .offset(query.skip)
      .limit(query.limit)
      .getManyAndCount();
    const replies = top.length
      ? await manager.find(CommunityComment, {
          where: { parentId: In(top.map((c) => c.id)), state: Not(DELETED) },
          relations: { author: true },
          order: { createdAt: 'ASC', id: 'ASC' },
        })
      : [];
    return paginate(
      top.map((c) => ({
        ...toDto(c, access.moderate),
        replies: replies
          .filter((r) => r.parentId === c.id)
          .map((r) => toDto(r, access.moderate)),
      })),
      total,
      query.page,
      query.limit,
    );
  }

  /** Sending the same comment again within a few minutes returns the first one. */
  create(
    actor: AuthUser,
    postId: string,
    dto: CreateCommentDto,
  ): Promise<CommunityCommentDto> {
    return this.dataSource.transaction(async (manager) => {
      const { post, access } = await this.posts.lockPost(
        manager,
        actor,
        postId,
      );
      assertTakesPart(access);
      if (post.state !== VISIBLE) throw removedByModerator();

      const parentId = dto.parentId ?? null;
      const repeated = await manager
        .createQueryBuilder(CommunityComment, 'c')
        .where({
          postId,
          authorId: actor.id,
          parentId: parentId ?? IsNull(),
          body: dto.body,
          state: VISIBLE,
        })
        .andWhere(`c.created_at > now() - interval '${DUPLICATE_WINDOW}'`)
        .getOne();
      if (repeated) return this.reload(manager, repeated.id, access);

      const parent = parentId
        ? await manager.findOneBy(CommunityComment, { id: parentId })
        : null;
      if (parentId) {
        const problem = parentProblem(
          parent && {
            ...parent,
            articleId: parent.postId,
            type: CommentType.PUBLIC,
          },
          postId,
          CommentType.PUBLIC,
        );
        if (problem) throw invalidParent(problem);
      }

      const { identifiers } = await manager.insert(CommunityComment, {
        postId,
        authorId: actor.id,
        parentId,
        body: dto.body,
      });
      const id = identifiers[0].id as string;
      await manager.update(
        CommunityPost,
        { id: postId },
        {
          commentCount: () => 'comment_count + 1',
          lastActivityAt: () => 'now()',
        },
      );
      await this.notify(manager, actor, access.community, post, parent, id);
      return this.reload(manager, id, access);
    });
  }

  /** The author only. */
  update(
    actor: AuthUser,
    id: string,
    body: string,
  ): Promise<CommunityCommentDto> {
    return this.dataSource.transaction(async (manager) => {
      const { comment, post, access } = await this.lockComment(
        manager,
        actor,
        id,
      );
      if (comment.authorId !== actor.id) {
        throw communityForbidden('You can only edit your own comments.');
      }
      assertTakesPart(access);
      if (comment.state !== VISIBLE || post.state !== VISIBLE) {
        throw removedByModerator();
      }
      if (body !== comment.body) {
        await manager.update(
          CommunityComment,
          { id },
          { body, editedAt: () => 'now()' },
        );
      }
      return this.reload(manager, id, access);
    });
  }

  /** The author or a moderator. */
  async remove(actor: AuthUser, id: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const { comment, access } = await this.lockComment(manager, actor, id);
      if (comment.authorId !== actor.id && !access.moderate) {
        throw communityForbidden('You can only delete your own comments.');
      }
      await this.setState(manager, actor, access, comment, DELETED);
    });
  }

  /** Hide a comment, or show a hidden one again. */
  moderate(
    actor: AuthUser,
    id: string,
    state: CommentState.HIDDEN | CommentState.VISIBLE,
  ): Promise<CommunityCommentDto> {
    return this.dataSource.transaction(async (manager) => {
      const { comment, access } = await this.lockComment(manager, actor, id);
      if (!access.moderate) {
        throw communityForbidden(
          'Only moderators can hide or restore comments.',
        );
      }
      if (comment.state !== state) {
        await this.setState(manager, actor, access, comment, state);
      }
      return this.reload(manager, id, access);
    });
  }

  // ── Helpers ────────────────────────────────────────────────────────────────

  /** 404 unless the caller may read the post, or wrote the comment (to delete it). */
  private async lockComment(
    manager: EntityManager,
    actor: AuthUser,
    id: string,
  ) {
    const found = await manager.findOneBy(CommunityComment, { id });
    if (!found) throw commentNotFound();
    const { post, access } = await this.posts.lockPost(
      manager,
      actor,
      found.postId,
      found.authorId,
    );
    const comment = await manager.findOneBy(CommunityComment, { id });
    if (!comment || comment.state === DELETED) throw commentNotFound();
    return { comment, post, access };
  }

  private async reload(
    manager: EntityManager,
    id: string,
    access: CommunityAccess,
  ): Promise<CommunityCommentDto> {
    const row = await manager.findOneOrFail(CommunityComment, {
      where: { id },
      relations: { author: true },
    });
    return toDto(row, access.moderate);
  }

  private async setState(
    manager: EntityManager,
    actor: AuthUser,
    { community }: CommunityAccess,
    comment: CommunityComment,
    state: CommentState,
  ): Promise<void> {
    const own = comment.authorId === actor.id;
    await manager.update(
      CommunityComment,
      { id: comment.id },
      state === DELETED && own
        ? { state }
        : { state, moderatedBy: actor.id, moderatedAt: () => 'now()' },
    );
    const change =
      Number(state === VISIBLE) - Number(comment.state === VISIBLE);
    if (change) {
      await manager.increment(
        CommunityPost,
        { id: comment.postId },
        'commentCount',
        change,
      );
    }
    const action = {
      [VISIBLE]: ActivityAction.COMMUNITY_COMMENT_RESTORED,
      [HIDDEN]: ActivityAction.COMMUNITY_COMMENT_HIDDEN,
      [DELETED]: ActivityAction.COMMUNITY_COMMENT_DELETED,
    }[state];
    await this.activityLogs.record(
      {
        actorId: actor.id,
        action,
        entityType: EntityType.COMMUNITY,
        entityId: community.id,
        metadata: {
          name: community.name,
          slug: community.slug,
          postId: comment.postId,
          commentId: comment.id,
          own,
        },
      },
      manager,
    );
  }

  /**
   * A reply tells the comment's author; every comment tells the post's author, unless that
   * is the same person. Only people who are still active members hear about it, and the
   * text names the community, never the post.
   */
  private async notify(
    manager: EntityManager,
    actor: AuthUser,
    community: Community,
    post: CommunityPost,
    parent: CommunityComment | null,
    commentId: string,
  ): Promise<void> {
    const members = await manager.find(CommunityMember, {
      where: {
        communityId: community.id,
        userId: In([post.authorId, parent?.authorId ?? post.authorId]),
        status: CommunityMemberStatus.ACTIVE,
        user: { isActive: true },
      },
    });
    const reachable = new Set(members.map((m) => m.userId));
    const { name } = await manager.findOneByOrFail(User, { id: actor.id });
    const common = {
      actorId: actor.id,
      link: `/communities/${community.slug}/posts/${post.id}#comment-${commentId}`,
      articleId: null,
    };
    if (parent && reachable.has(parent.authorId)) {
      await this.notifications.notify(manager, {
        ...common,
        recipientIds: [parent.authorId],
        type: 'COMMENT_REPLY',
        title: `${name} replied to your comment in ${community.name}`,
      });
    }
    if (post.authorId !== parent?.authorId && reachable.has(post.authorId)) {
      await this.notifications.notify(manager, {
        ...common,
        recipientIds: [post.authorId],
        type: 'NEW_COMMENT',
        title: `${name} commented on your post in ${community.name}`,
      });
    }
  }
}

function toDto(c: CommunityComment, moderator: boolean): CommunityCommentDto {
  const show = c.state === VISIBLE || (c.state === HIDDEN && moderator);
  return {
    id: c.id,
    body: show ? c.body : null,
    state: c.state,
    author: {
      id: c.authorId,
      name: c.author?.name ?? '',
      avatarUrl: c.author?.avatarUrl ?? null,
    },
    parentId: c.parentId,
    createdAt: c.createdAt,
    updatedAt: c.editedAt ?? c.createdAt,
    editedAt: c.editedAt,
    replies: [],
  };
}
