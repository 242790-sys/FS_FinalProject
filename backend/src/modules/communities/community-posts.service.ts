import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import {
  paginate,
  PaginatedResponse,
} from '../../common/dto/paginated-response.dto';
import { CommentState } from '../../common/enums/comment.enum';
import { AuthUser } from '../../common/interfaces/auth-user.interface';
import {
  ActivityAction,
  EntityType,
} from '../activity-logs/activity-log.constants';
import { ActivityLogService } from '../activity-logs/activity-logs.service';
import {
  HEADLINE_SQL,
  normalizeHeadline,
  normalizeSearchText,
  TS_QUERY,
} from '../articles/article-search';
import {
  accessTo,
  assertTakesPart,
  CommunityAccess,
  lockCommunity,
} from './community-access';
import {
  communityForbidden,
  communityNotFound,
  DUPLICATE_WINDOW,
  postNotFound,
  readableCommunities,
  removedByModerator,
} from './community-rules';
import {
  CreatePostDto,
  PostDetailDto,
  PostQueryDto,
  PostSearchQueryDto,
  PostSummaryDto,
  UpdatePostDto,
} from './dto/community-post.dto';
import { CommunityPost } from './entities/community-post.entity';
import { Community } from './entities/community.entity';

const { VISIBLE, HIDDEN, DELETED } = CommentState;
const EXCERPT_LENGTH = 280;

/**
 * Posts in communities (FR-13). Reads go through `readableCommunities` or `accessTo`, the
 * two forms of the one reading rule; writes lock the community row first (see
 * `lockCommunity`) and only then look at rights, state and duplicates.
 */
@Injectable()
export class CommunityPostsService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly activityLogs: ActivityLogService,
  ) {}

  // ── Reading ────────────────────────────────────────────────────────────────

  /** One community's posts. Its moderators also see the hidden ones. */
  async feed(
    viewer: AuthUser | undefined,
    communityId: string,
    query: PostQueryDto,
  ): Promise<PaginatedResponse<PostSummaryDto>> {
    const { manager } = this.dataSource;
    const community = await manager.findOneBy(Community, { id: communityId });
    if (!community) throw communityNotFound();
    const access = await accessTo(manager, community, viewer);
    if (!access.read) {
      throw communityForbidden('Only members can read this community.');
    }
    return this.find(
      viewer,
      { ...query, skip: query.skip, communityId },
      access.moderate ? [VISIBLE, HIDDEN] : [VISIBLE],
    );
  }

  /** Posts from every community the caller may read. */
  search(
    viewer: AuthUser | undefined,
    query: PostSearchQueryDto,
  ): Promise<PaginatedResponse<PostSummaryDto>> {
    return this.find(viewer, query, [VISIBLE]);
  }

  async detail(
    viewer: AuthUser | undefined,
    id: string,
  ): Promise<PostDetailDto> {
    const post = await this.dataSource.manager.findOne(CommunityPost, {
      where: { id },
      relations: { author: true, community: true },
    });
    if (!post?.community || post.state === DELETED) throw postNotFound();
    const access = await accessTo(
      this.dataSource.manager,
      post.community,
      viewer,
    );
    if (!access.read) throw postNotFound();

    const own = post.authorId === viewer?.id;
    const open =
      access.member && !post.community.archivedAt && post.state === VISIBLE;
    const show = post.state === VISIBLE || access.moderate;
    return {
      ...toPostBase(post),
      title: show ? post.title : null,
      body: show ? post.body : null,
      can: {
        comment: open,
        edit: open && own,
        remove: own || access.moderate,
        moderate: access.moderate,
      },
    };
  }

  // ── Writing ────────────────────────────────────────────────────────────────

  /** Sending the same post again within a few minutes returns the first one. */
  async create(
    actor: AuthUser,
    communityId: string,
    dto: CreatePostDto,
  ): Promise<PostDetailDto> {
    const id = await this.dataSource.transaction(async (manager) => {
      const community = await lockCommunity(manager, communityId);
      assertTakesPart(await accessTo(manager, community, actor));
      const repeated = await manager
        .createQueryBuilder(CommunityPost, 'p')
        .where({
          communityId,
          authorId: actor.id,
          title: dto.title,
          body: dto.body,
          state: VISIBLE,
        })
        .andWhere(`p.created_at > now() - interval '${DUPLICATE_WINDOW}'`)
        .getOne();
      if (repeated) return repeated.id;

      const { identifiers } = await manager.insert(CommunityPost, {
        communityId,
        authorId: actor.id,
        title: dto.title,
        body: dto.body,
      });
      await manager.increment(Community, { id: communityId }, 'postCount', 1);
      return identifiers[0].id as string;
    });
    return this.detail(actor, id);
  }

  /** The author only. */
  async update(
    actor: AuthUser,
    id: string,
    dto: UpdatePostDto,
  ): Promise<PostDetailDto> {
    await this.dataSource.transaction(async (manager) => {
      const { post, access } = await this.lockPost(manager, actor, id);
      if (post.authorId !== actor.id) {
        throw communityForbidden('You can only edit your own posts.');
      }
      assertTakesPart(access);
      if (post.state !== VISIBLE) throw removedByModerator();
      const title = dto.title ?? post.title;
      const body = dto.body ?? post.body;
      if (title === post.title && body === post.body) return;
      await manager.update(
        CommunityPost,
        { id },
        { title, body, editedAt: () => 'now()' },
      );
    });
    return this.detail(actor, id);
  }

  /**
   * The author (also after leaving, or in an archived community) or a moderator. The row
   * stays with state DELETED; nobody can open it any more.
   */
  async remove(actor: AuthUser, id: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const { post, access } = await this.lockPost(manager, actor, id);
      const own = post.authorId === actor.id;
      if (!own && !access.moderate) {
        throw communityForbidden('You can only delete your own posts.');
      }
      await this.setState(manager, actor, access, post, DELETED);
    });
  }

  /** Hide a post, or show a hidden one again. Works in archived communities too. */
  async moderate(
    actor: AuthUser,
    id: string,
    state: CommentState.HIDDEN | CommentState.VISIBLE,
  ): Promise<PostDetailDto> {
    await this.dataSource.transaction(async (manager) => {
      const { post, access } = await this.lockPost(manager, actor, id);
      if (!access.moderate) {
        throw communityForbidden('Only moderators can hide or restore posts.');
      }
      if (post.state === state) return;
      await this.setState(manager, actor, access, post, state);
    });
    return this.detail(actor, id);
  }

  /**
   * Locks the post's community and reads the post again. 404 unless the caller may read it.
   * People who left a private community can still reach what they wrote, to delete it:
   * `writtenBy` is the author of the post, or of the comment being changed.
   */
  async lockPost(
    manager: EntityManager,
    actor: AuthUser,
    id: string,
    writtenBy?: string,
  ): Promise<{ post: CommunityPost; access: CommunityAccess }> {
    const found = await manager.findOneBy(CommunityPost, { id });
    if (!found) throw postNotFound();
    const community = await lockCommunity(manager, found.communityId);
    const access = await accessTo(manager, community, actor);
    const post = await manager.findOneBy(CommunityPost, { id });
    if (!post || post.state === DELETED) throw postNotFound();
    if (!access.read && (writtenBy ?? post.authorId) !== actor.id) {
      throw postNotFound();
    }
    return { post, access };
  }

  // ── Helpers ────────────────────────────────────────────────────────────────

  private async find(
    viewer: AuthUser | undefined,
    query: Pick<PostSearchQueryDto, 'page' | 'limit' | 'skip' | 'sort'> & {
      q?: string;
      communityId?: string;
    },
    states: CommentState[],
  ): Promise<PaginatedResponse<PostSummaryDto>> {
    const readable = readableCommunities(viewer);
    const qb = this.dataSource.manager
      .createQueryBuilder(CommunityPost, 'p')
      .innerJoinAndSelect('p.author', 'u')
      .innerJoinAndSelect('p.community', 'c')
      .where('p.state IN (:...states)', { states })
      .andWhere(readable.sql, readable.params)
      .offset(query.skip)
      .limit(query.limit);
    if (query.communityId) {
      qb.andWhere('p.community_id = :communityId', {
        communityId: query.communityId,
      });
    }
    const q = normalizeSearchText(query.q);
    if (q) qb.andWhere(`p.search_vector @@ ${TS_QUERY}`, { q });

    const sort = query.sort ?? (q ? 'relevance' : 'newest');
    if (sort === 'relevance' && q) {
      qb.addSelect(`ts_rank_cd(p.search_vector, ${TS_QUERY})`, 'rank');
      qb.addOrderBy('rank', 'DESC');
    } else if (sort === 'active') {
      qb.addOrderBy('p.lastActivityAt', 'DESC');
    }
    qb.addOrderBy('p.createdAt', 'DESC').addOrderBy('p.id', 'DESC');

    const [rows, total] = await qb.getManyAndCount();
    const headlines = q ? await this.headlines(rows, q) : null;
    return paginate(
      rows.map((p) => ({
        ...toPostBase(p),
        title: p.title,
        excerpt: excerptOf(p.body),
        headline: normalizeHeadline(headlines?.get(p.id)),
      })),
      total,
      query.page,
      query.limit,
    );
  }

  private async headlines(
    posts: CommunityPost[],
    q: string,
  ): Promise<Map<string, string>> {
    if (!posts.length) return new Map();
    const rows: { id: string; headline: string }[] =
      await this.dataSource.query(
        `SELECT a.id, ${HEADLINE_SQL} AS headline
           FROM (SELECT id, body AS body_text FROM community_posts WHERE id = ANY($1::uuid[])) a`,
        [posts.map((p) => p.id), q],
      );
    return new Map(rows.map((r) => [r.id, r.headline]));
  }

  private async setState(
    manager: EntityManager,
    actor: AuthUser,
    { community }: CommunityAccess,
    post: CommunityPost,
    state: CommentState,
  ): Promise<void> {
    const own = post.authorId === actor.id;
    await manager.update(
      CommunityPost,
      { id: post.id },
      state === DELETED && own
        ? { state }
        : { state, moderatedBy: actor.id, moderatedAt: () => 'now()' },
    );
    const change = Number(state === VISIBLE) - Number(post.state === VISIBLE);
    if (change) {
      await manager.increment(
        Community,
        { id: community.id },
        'postCount',
        change,
      );
    }
    const action = {
      [VISIBLE]: ActivityAction.COMMUNITY_POST_RESTORED,
      [HIDDEN]: ActivityAction.COMMUNITY_POST_HIDDEN,
      [DELETED]: ActivityAction.COMMUNITY_POST_DELETED,
    }[state];
    // Logged against the community: the post's title may be private.
    await this.activityLogs.record(
      {
        actorId: actor.id,
        action,
        entityType: EntityType.COMMUNITY,
        entityId: community.id,
        metadata: {
          name: community.name,
          slug: community.slug,
          postId: post.id,
          own,
        },
      },
      manager,
    );
  }
}

function toPostBase(p: CommunityPost) {
  return {
    id: p.id,
    state: p.state,
    author: {
      id: p.authorId,
      name: p.author?.name ?? '',
      avatarUrl: p.author?.avatarUrl ?? null,
    },
    community: {
      id: p.communityId,
      name: p.community?.name ?? '',
      slug: p.community?.slug ?? '',
      archived: !!p.community?.archivedAt,
    },
    commentCount: p.commentCount,
    createdAt: p.createdAt,
    editedAt: p.editedAt,
    lastActivityAt: p.lastActivityAt,
  };
}

function excerptOf(body: string): string {
  const text = body.replace(/\s+/g, ' ');
  return text.length <= EXCERPT_LENGTH
    ? text
    : `${[...text.slice(0, EXCERPT_LENGTH)].slice(0, -1).join('').trimEnd()}…`;
}
