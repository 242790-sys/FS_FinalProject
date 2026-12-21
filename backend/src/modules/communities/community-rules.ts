import { HttpStatus } from '@nestjs/common';
import { Role } from '../../common/enums/role.enum';
import { AppException } from '../../common/exceptions/app.exception';
import { AuthUser } from '../../common/interfaces/auth-user.interface';
import {
  CommunityMemberStatus,
  CommunityRole,
  CommunityVisibility,
} from './community.enums';

/**
 * Who may do what in a community (docs/08-security.md). Pure functions, so every case is
 * unit-tested directly. The facts passed in are always read from the database for the
 * request at hand, never taken from the request itself.
 */
export interface Membership {
  role: CommunityRole;
  status: CommunityMemberStatus;
}

type Viewer = Pick<AuthUser, 'role'> | null | undefined;

const isSiteAdmin = (viewer: Viewer): boolean => viewer?.role === Role.ADMIN;

export const isActive = (m: Membership | null | undefined): m is Membership =>
  m?.status === CommunityMemberStatus.ACTIVE;

/**
 * The one check for reading what is inside a community. Private ones are open to active
 * members and, for moderation and safety, to site admins. Site editors get no exception.
 */
export function canRead(
  visibility: CommunityVisibility,
  viewer: Viewer,
  membership: Membership | null,
): boolean {
  return (
    visibility === CommunityVisibility.PUBLIC ||
    isActive(membership) ||
    isSiteAdmin(viewer)
  );
}

/**
 * The same rule as `canRead`, as a condition for lists and search over many communities
 * (alias `c`). An end-to-end test holds the two together.
 */
export function readableCommunities(
  viewer: Pick<AuthUser, 'id' | 'role'> | null | undefined,
): { sql: string; params: Record<string, unknown> } {
  if (isSiteAdmin(viewer)) return { sql: 'TRUE', params: {} };
  if (!viewer) return { sql: `c.visibility = 'PUBLIC'`, params: {} };
  return {
    sql: `(c.visibility = 'PUBLIC' OR EXISTS (
      SELECT 1 FROM community_members m
       WHERE m.community_id = c.id AND m.user_id = :viewerId AND m.status = 'ACTIVE'))`,
    params: { viewerId: viewer.id },
  };
}

/** The member list, in public communities too. */
export function canSeeMembers(
  viewer: Viewer,
  membership: Membership | null,
): boolean {
  return isActive(membership) || isSiteAdmin(viewer);
}

/** Details, moderators and handing the community over. */
export function canManage(
  viewer: Viewer,
  membership: Membership | null,
): boolean {
  return (
    isSiteAdmin(viewer) ||
    (isActive(membership) && membership.role === CommunityRole.ADMINISTRATOR)
  );
}

/** Posting and commenting. Site staff have to join like everyone else. */
export function canTakePart(membership: Membership | null): boolean {
  return isActive(membership);
}

/**
 * Hiding, restoring and deleting other people's posts and comments: the community's own
 * administrator and moderators, site admins, and site editors where everyone can read.
 */
export function canModerate(
  visibility: CommunityVisibility,
  viewer: Viewer,
  membership: Membership | null,
): boolean {
  return (
    isSiteAdmin(viewer) ||
    (isActive(membership) && membership.role !== CommunityRole.MEMBER) ||
    (viewer?.role === Role.EDITOR && visibility === CommunityVisibility.PUBLIC)
  );
}

export function canArchive(viewer: Viewer): boolean {
  return isSiteAdmin(viewer);
}

/** How long sending the same text again counts as one submission (a PostgreSQL interval). */
export const DUPLICATE_WINDOW = '5 minutes';

// ── Errors ───────────────────────────────────────────────────────────────────

export const communityNotFound = () =>
  new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Community not found.');

/** Also for private posts: someone who may not read one is not told that it exists. */
export const postNotFound = () =>
  new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Post not found.');

export const removedByModerator = () =>
  new AppException(
    HttpStatus.CONFLICT,
    'REMOVED_BY_MODERATOR',
    'A moderator removed this, so it can no longer be changed or answered.',
  );

export const memberNotFound = () =>
  new AppException(
    HttpStatus.NOT_FOUND,
    'NOT_FOUND',
    'That person is not a member of this community.',
  );

export const communityForbidden = (message: string) =>
  new AppException(HttpStatus.FORBIDDEN, 'FORBIDDEN', message);

export const communityArchived = () =>
  new AppException(
    HttpStatus.CONFLICT,
    'COMMUNITY_ARCHIVED',
    'This community is archived. It can be read but not changed.',
  );

/** Removing or demoting the only administrator would leave nobody in charge. */
export const administratorMustTransfer = () =>
  new AppException(
    HttpStatus.CONFLICT,
    'COMMUNITY_ADMINISTRATOR',
    'Hand the community to another member first.',
  );
