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

const isActive = (m: Membership | null | undefined): m is Membership =>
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

export function canArchive(viewer: Viewer): boolean {
  return isSiteAdmin(viewer);
}

// ── Errors ───────────────────────────────────────────────────────────────────

export const communityNotFound = () =>
  new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Community not found.');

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
