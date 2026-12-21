import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, Not, Repository } from 'typeorm';
import {
  paginate,
  PaginatedResponse,
} from '../../common/dto/paginated-response.dto';
import { AppException } from '../../common/exceptions/app.exception';
import { AuthUser } from '../../common/interfaces/auth-user.interface';
import { slugify } from '../../common/utils/slugify';
import {
  ActivityAction,
  EntityType,
} from '../activity-logs/activity-log.constants';
import { ActivityLogService } from '../activity-logs/activity-logs.service';
import { normalizeSearchText } from '../articles/article-search';
import { Category } from '../categories/entities/category.entity';
import { escapeLike } from '../search/search.service';
import { lockCommunity } from './community-access';
import {
  administratorMustTransfer,
  canArchive,
  canManage,
  canModerate,
  canRead,
  canSeeMembers,
  canTakePart,
  communityArchived,
  communityForbidden,
  communityNotFound,
  memberNotFound,
} from './community-rules';
import { CommunityMemberStatus, CommunityRole } from './community.enums';
import {
  CommunityDetailDto,
  CommunityMemberDto,
  CommunityMemberQueryDto,
  CommunityQueryDto,
  CommunitySummaryDto,
  CreateCommunityDto,
  UpdateCommunityDto,
} from './dto/community.dto';
import { CommunityMember } from './entities/community-member.entity';
import { Community } from './entities/community.entity';

const { ACTIVE } = CommunityMemberStatus;
const { ADMINISTRATOR, MODERATOR, MEMBER } = CommunityRole;

/**
 * Communities and membership (FR-13). Every write locks the community row first and only
 * then reads the caller's role, so simultaneous joins, role changes and transfers happen one
 * after another and each is judged on what the one before it left behind.
 */
@Injectable()
export class CommunitiesService {
  constructor(
    @InjectRepository(Community)
    private readonly communities: Repository<Community>,
    @InjectRepository(CommunityMember)
    private readonly memberships: Repository<CommunityMember>,
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly activityLogs: ActivityLogService,
  ) {}

  // ── Reading ────────────────────────────────────────────────────────────────

  /** The directory: largest first, archived ones last. */
  async list(
    viewer: AuthUser | undefined,
    query: CommunityQueryDto,
  ): Promise<PaginatedResponse<CommunitySummaryDto>> {
    const qb = this.communities
      .createQueryBuilder('c')
      .innerJoinAndSelect('c.category', 'category')
      .addSelect('(c.archived_at IS NOT NULL)', 'is_archived')
      .orderBy('is_archived', 'ASC')
      .addOrderBy('c.memberCount', 'DESC')
      .addOrderBy('c.name', 'ASC')
      .offset(query.skip)
      .limit(query.limit);

    const q = normalizeSearchText(query.q);
    if (q) {
      qb.andWhere('(c.name ILIKE :q OR c.description ILIKE :q)', {
        q: `%${escapeLike(q)}%`,
      });
    }
    if (query.topic) {
      qb.andWhere('category.slug = :topic', { topic: query.topic });
    }
    if (query.joined === 'true') {
      if (!viewer) {
        throw new AppException(
          HttpStatus.UNAUTHORIZED,
          'UNAUTHORIZED',
          'Please log in to continue.',
        );
      }
      qb.innerJoin(
        CommunityMember,
        'm',
        'm.community_id = c.id AND m.user_id = :me AND m.status = :active',
        { me: viewer.id, active: ACTIVE },
      );
    }

    const [rows, total] = await qb.getManyAndCount();
    const mine =
      viewer && rows.length
        ? await this.memberships.findBy({
            userId: viewer.id,
            communityId: In(rows.map((c) => c.id)),
          })
        : [];
    const byCommunity = new Map(mine.map((m) => [m.communityId, m]));
    return paginate(
      rows.map((c) => toSummary(c, byCommunity.get(c.id) ?? null, viewer)),
      total,
      query.page,
      query.limit,
    );
  }

  async detail(
    viewer: AuthUser | undefined,
    slug: string,
  ): Promise<CommunityDetailDto> {
    const community = await this.communities.findOne({
      where: { slug },
      relations: { category: true },
    });
    if (!community) throw communityNotFound();

    const membership = await this.membershipOf(community.id, viewer);
    const read = canRead(community.visibility, viewer, membership);
    const team = read
      ? await this.memberships.find({
          where: { communityId: community.id, role: Not(MEMBER) },
          relations: { user: true },
          order: { role: 'ASC', user: { name: 'ASC' } },
        })
      : [];
    return {
      ...toSummary(community, membership, viewer),
      team: team.map(toMember),
      can: {
        read,
        seeMembers: canSeeMembers(viewer, membership),
        takePart: canTakePart(membership) && community.archivedAt === null,
        moderate: canModerate(community.visibility, viewer, membership),
        manage: canManage(viewer, membership),
        archive: canArchive(viewer),
      },
      needsAdministrator:
        canArchive(viewer) &&
        !team.some((m) => m.role === ADMINISTRATOR && m.user?.isActive),
    };
  }

  /** Active members: administrator, moderators, then everyone else by name. */
  async members(
    viewer: AuthUser,
    id: string,
    query: CommunityMemberQueryDto,
  ): Promise<PaginatedResponse<CommunityMemberDto>> {
    if (!(await this.communities.existsBy({ id }))) throw communityNotFound();
    if (!canSeeMembers(viewer, await this.membershipOf(id, viewer))) {
      throw communityForbidden('Join this community to see its members.');
    }
    const qb = this.memberships
      .createQueryBuilder('m')
      .innerJoinAndSelect('m.user', 'u')
      .where('m.communityId = :id', { id })
      .andWhere('m.status = :active', { active: ACTIVE })
      .orderBy('m.role', 'ASC')
      .addOrderBy('u.name', 'ASC')
      .addOrderBy('u.id', 'ASC')
      .offset(query.skip)
      .limit(query.limit);
    const q = normalizeSearchText(query.q);
    if (q) qb.andWhere('u.name ILIKE :q', { q: `%${escapeLike(q)}%` });
    const [rows, total] = await qb.getManyAndCount();
    return paginate(rows.map(toMember), total, query.page, query.limit);
  }

  // ── Creating and managing ──────────────────────────────────────────────────

  /** The creator starts as the community administrator and can hand it over. */
  async create(
    actor: AuthUser,
    dto: CreateCommunityDto,
  ): Promise<CommunityDetailDto> {
    const slug = slugify(dto.name, 90);
    await this.dataSource.transaction(async (manager) => {
      await this.assertTopic(dto.categoryId, manager);
      await this.assertNameFree(manager, dto.name, { slug });
      const repo = manager.getRepository(Community);
      const community = await repo.save(
        repo.create({
          name: dto.name,
          slug,
          description: dto.description,
          categoryId: dto.categoryId,
          createdBy: actor.id,
          memberCount: 1,
        }),
      );
      await manager.getRepository(CommunityMember).insert({
        communityId: community.id,
        userId: actor.id,
        role: ADMINISTRATOR,
      });
      await this.log(manager, actor, community, 'COMMUNITY_CREATED');
    });
    return this.detail(actor, slug);
  }

  async update(
    actor: AuthUser,
    id: string,
    dto: UpdateCommunityDto,
  ): Promise<CommunityDetailDto> {
    const slug = await this.locked(id, async (community, manager) => {
      await this.assertManages(community, actor, manager);
      if (dto.archived !== undefined && !canArchive(actor)) {
        throw communityForbidden(
          'Only a site administrator can archive or reopen a community.',
        );
      }
      const wasArchived = community.archivedAt !== null;
      const archive = dto.archived ?? wasArchived;

      const changed: string[] = [];
      if (dto.name !== undefined && dto.name !== community.name) {
        await this.assertNameFree(manager, dto.name, { exceptId: id });
        community.name = dto.name;
        changed.push('name');
      }
      if (
        dto.description !== undefined &&
        dto.description !== community.description
      ) {
        community.description = dto.description;
        changed.push('description');
      }
      if (
        dto.categoryId !== undefined &&
        dto.categoryId !== community.categoryId
      ) {
        await this.assertTopic(dto.categoryId, manager);
        community.categoryId = dto.categoryId;
        changed.push('topic');
      }
      // Editing an archived community means reopening it, at least in the same request.
      if (changed.length && wasArchived && archive) throw communityArchived();
      if (archive !== wasArchived) {
        community.archivedAt = archive ? new Date() : null;
      }
      await manager.getRepository(Community).save(community);

      if (changed.length) {
        await this.log(manager, actor, community, 'COMMUNITY_UPDATED', {
          fields: changed,
        });
      }
      if (archive !== wasArchived) {
        await this.log(
          manager,
          actor,
          community,
          archive ? 'COMMUNITY_ARCHIVED' : 'COMMUNITY_REOPENED',
        );
      }
      return community.slug;
    });
    return this.detail(actor, slug);
  }

  /** Makes a member a moderator, or a moderator a member. */
  async changeRole(
    actor: AuthUser,
    id: string,
    userId: string,
    role: CommunityRole.MODERATOR | CommunityRole.MEMBER,
  ): Promise<CommunityMemberDto> {
    return this.locked(id, async (community, manager) => {
      await this.assertManages(community, actor, manager);
      if (community.archivedAt) throw communityArchived();
      const target = await this.activeMember(id, userId, manager);
      if (target.role === ADMINISTRATOR) throw administratorMustTransfer();
      if (target.role !== role) {
        await this.setRole(id, userId, role, manager);
        await this.log(manager, actor, community, 'COMMUNITY_ROLE_CHANGED', {
          member: target.user.name,
          from: target.role,
          to: role,
        });
      }
      return toMember({ ...target, role });
    });
  }

  /**
   * Hands the community to another active member. The previous administrator stays as a
   * moderator, and loses the role first: the database allows only one administrator.
   */
  async transfer(
    actor: AuthUser,
    id: string,
    userId: string,
  ): Promise<CommunityDetailDto> {
    const slug = await this.locked(id, async (community, manager) => {
      await this.assertManages(community, actor, manager);
      if (community.archivedAt) throw communityArchived();
      const target = await this.activeMember(id, userId, manager);
      if (target.role === ADMINISTRATOR) return community.slug;
      if (!target.user.isActive) {
        throw new AppException(
          HttpStatus.CONFLICT,
          'ACCOUNT_DEACTIVATED',
          "That person's account is deactivated. Choose another member.",
        );
      }
      const previous = await manager.getRepository(CommunityMember).findOne({
        where: { communityId: id, role: ADMINISTRATOR },
        relations: { user: true },
      });
      if (previous) await this.setRole(id, previous.userId, MODERATOR, manager);
      await this.setRole(id, userId, ADMINISTRATOR, manager);
      await this.log(manager, actor, community, 'COMMUNITY_TRANSFERRED', {
        from: previous?.user?.name ?? null,
        to: target.user.name,
      });
      return community.slug;
    });
    return this.detail(actor, slug);
  }

  // ── Joining and leaving ────────────────────────────────────────────────────

  /** Joining again changes nothing. */
  async join(actor: AuthUser, id: string): Promise<CommunityDetailDto> {
    const slug = await this.locked(id, async (community, manager) => {
      const current = await this.membershipOf(id, actor, manager);
      if (current?.status === ACTIVE) return community.slug;
      if (community.archivedAt) throw communityArchived();
      // Asked already, blocked, or private: requests arrive in phase C3.
      if (current || !canRead(community.visibility, null, null)) {
        throw communityForbidden("You can't join this community.");
      }
      await manager
        .getRepository(CommunityMember)
        .insert({ communityId: id, userId: actor.id, role: MEMBER });
      await this.countMembers(id, 1, manager);
      return community.slug;
    });
    return this.detail(actor, slug);
  }

  /** Leaving twice changes nothing. Works in archived communities too. */
  async leave(actor: AuthUser, id: string): Promise<void> {
    await this.locked(id, async (_community, manager) => {
      const current = await this.membershipOf(id, actor, manager);
      // A blocked person's row has to stay, or leaving would lift the block.
      if (current?.status !== ACTIVE) return;
      if (current.role === ADMINISTRATOR) throw administratorMustTransfer();
      await manager
        .getRepository(CommunityMember)
        .delete({ communityId: id, userId: actor.id });
      await this.countMembers(id, -1, manager);
    });
  }

  // ── Helpers ────────────────────────────────────────────────────────────────

  private locked<T>(
    id: string,
    work: (community: Community, manager: EntityManager) => Promise<T>,
  ): Promise<T> {
    return this.dataSource.transaction(async (manager) => {
      return work(await lockCommunity(manager, id), manager);
    });
  }

  private async membershipOf(
    communityId: string,
    viewer: AuthUser | undefined,
    manager?: EntityManager,
  ): Promise<CommunityMember | null> {
    if (!viewer) return null;
    const repo = manager?.getRepository(CommunityMember) ?? this.memberships;
    return repo.findOneBy({ communityId, userId: viewer.id });
  }

  private async assertManages(
    community: Community,
    actor: AuthUser,
    manager: EntityManager,
  ): Promise<void> {
    const membership = await this.membershipOf(community.id, actor, manager);
    if (!canManage(actor, membership)) {
      throw communityForbidden(
        'Only the community administrator can change this.',
      );
    }
  }

  private async activeMember(
    communityId: string,
    userId: string,
    manager: EntityManager,
  ) {
    const row = await manager.getRepository(CommunityMember).findOne({
      where: { communityId, userId, status: ACTIVE },
      relations: { user: true },
    });
    if (!row?.user) throw memberNotFound();
    return { ...row, user: row.user };
  }

  private async setRole(
    communityId: string,
    userId: string,
    role: CommunityRole,
    manager: EntityManager,
  ): Promise<void> {
    await manager
      .getRepository(CommunityMember)
      .update({ communityId, userId }, { role });
  }

  private async countMembers(
    id: string,
    by: 1 | -1,
    manager: EntityManager,
  ): Promise<void> {
    await manager.getRepository(Community).increment({ id }, 'memberCount', by);
  }

  private async assertTopic(
    categoryId: string,
    manager: EntityManager,
  ): Promise<void> {
    if (await manager.existsBy(Category, { id: categoryId })) return;
    throw new AppException(
      HttpStatus.BAD_REQUEST,
      'VALIDATION_ERROR',
      'That topic no longer exists. Choose another one.',
      [{ field: 'categoryId', message: 'Topic not found.' }],
    );
  }

  private async assertNameFree(
    manager: EntityManager,
    name: string,
    { slug = null, exceptId }: { slug?: string | null; exceptId?: string },
  ): Promise<void> {
    const qb = manager
      .createQueryBuilder(Community, 'c')
      .where('(LOWER(c.name) = LOWER(:name) OR c.slug = :slug)', {
        name,
        slug,
      });
    if (exceptId) qb.andWhere('c.id <> :exceptId', { exceptId });
    if (!(await qb.getExists())) return;
    throw new AppException(
      HttpStatus.CONFLICT,
      'COMMUNITY_EXISTS',
      'A community with this name or web address already exists.',
      [{ field: 'name', message: 'Already in use.' }],
    );
  }

  private async log(
    manager: EntityManager,
    actor: AuthUser,
    community: Community,
    action: keyof typeof ActivityAction,
    metadata: Record<string, unknown> = {},
  ): Promise<void> {
    await this.activityLogs.record(
      {
        actorId: actor.id,
        action: ActivityAction[action],
        entityType: EntityType.COMMUNITY,
        entityId: community.id,
        metadata: { ...metadata, name: community.name, slug: community.slug },
      },
      manager,
    );
  }
}

function toSummary(
  c: Community,
  membership: CommunityMember | null,
  viewer: AuthUser | undefined,
): CommunitySummaryDto {
  return {
    id: c.id,
    name: c.name,
    slug: c.slug,
    description: c.description,
    visibility: c.visibility,
    topic: {
      id: c.categoryId,
      name: c.category?.name ?? '',
      slug: c.category?.slug ?? '',
    },
    memberCount: c.memberCount,
    postCount: canRead(c.visibility, viewer, membership) ? c.postCount : null,
    archived: c.archivedAt !== null,
    createdAt: c.createdAt,
    membership: membership && {
      role: membership.role,
      status: membership.status,
    },
  };
}

function toMember(m: CommunityMember): CommunityMemberDto {
  return {
    id: m.userId,
    name: m.user?.name ?? '',
    avatarUrl: m.user?.avatarUrl ?? null,
    role: m.role,
    joinedAt: m.createdAt,
  };
}
