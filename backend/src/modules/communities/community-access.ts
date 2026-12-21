import { EntityManager } from 'typeorm';
import { AuthUser } from '../../common/interfaces/auth-user.interface';
import {
  canModerate,
  canRead,
  canTakePart,
  communityArchived,
  communityForbidden,
  communityNotFound,
} from './community-rules';
import { CommunityMember } from './entities/community-member.entity';
import { Community } from './entities/community.entity';

/** What one person may do inside one community, read from the database for this request. */
export interface CommunityAccess {
  community: Community;
  /** Active membership, whatever the role. */
  member: boolean;
  read: boolean;
  moderate: boolean;
}

/** Every write in a community takes this lock first, so they happen one after another. */
export async function lockCommunity(
  manager: EntityManager,
  id: string,
): Promise<Community> {
  const community = await manager.getRepository(Community).findOne({
    where: { id },
    lock: { mode: 'pessimistic_write' },
  });
  if (!community) throw communityNotFound();
  return community;
}

export async function accessTo(
  manager: EntityManager,
  community: Community,
  viewer: AuthUser | undefined,
): Promise<CommunityAccess> {
  const membership = viewer
    ? await manager
        .getRepository(CommunityMember)
        .findOneBy({ communityId: community.id, userId: viewer.id })
    : null;
  return {
    community,
    member: canTakePart(membership),
    read: canRead(community.visibility, viewer, membership),
    moderate: canModerate(community.visibility, viewer, membership),
  };
}

/** Posting, commenting and editing: active members, while the community is open. */
export function assertTakesPart({ member, community }: CommunityAccess): void {
  if (!member) {
    throw communityForbidden('Join this community to post and comment.');
  }
  if (community.archivedAt) throw communityArchived();
}
