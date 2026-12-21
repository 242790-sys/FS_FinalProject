import { Role } from '../../common/enums/role.enum';
import {
  canArchive,
  canManage,
  canModerate,
  canRead,
  canSeeMembers,
  canTakePart,
  Membership,
  readableCommunities,
} from './community-rules';
import {
  CommunityMemberStatus as Status,
  CommunityRole,
  CommunityVisibility as Visibility,
} from './community.enums';

const as = (role: CommunityRole, status = Status.ACTIVE): Membership => ({
  role,
  status,
});
const member = as(CommunityRole.MEMBER);
const moderator = as(CommunityRole.MODERATOR);
const administrator = as(CommunityRole.ADMINISTRATOR);
const pending = as(CommunityRole.MEMBER, Status.PENDING);
const blocked = as(CommunityRole.MEMBER, Status.BLOCKED);
const everyone = [null, ...Object.values(Role).map((role) => ({ role }))];
const notAdmins = everyone.filter((v) => v?.role !== Role.ADMIN);
const admin = { role: Role.ADMIN };

describe('community rules', () => {
  it('lets anyone read a public community, blocked people included', () => {
    for (const viewer of everyone) {
      for (const m of [null, member, pending, blocked]) {
        expect(canRead(Visibility.PUBLIC, viewer, m)).toBe(true);
      }
    }
  });

  it('opens a private community to active members and site admins only', () => {
    for (const viewer of notAdmins) {
      for (const m of [null, pending, blocked]) {
        expect(canRead(Visibility.PRIVATE, viewer, m)).toBe(false);
      }
    }
    for (const m of [member, moderator, administrator]) {
      expect(canRead(Visibility.PRIVATE, { role: Role.READER }, m)).toBe(true);
    }
    expect(canRead(Visibility.PRIVATE, admin, null)).toBe(true);
  });

  it('shows the member list to active members and site admins only', () => {
    for (const viewer of notAdmins) {
      for (const m of [null, pending, blocked]) {
        expect(canSeeMembers(viewer, m)).toBe(false);
      }
      expect(canSeeMembers(viewer, member)).toBe(true);
    }
    expect(canSeeMembers(admin, null)).toBe(true);
  });

  it('lets only its administrator and site admins manage a community', () => {
    for (const viewer of notAdmins) {
      for (const m of [null, member, moderator, pending, blocked]) {
        expect(canManage(viewer, m)).toBe(false);
      }
      expect(canManage(viewer, administrator)).toBe(true);
    }
    expect(canManage(admin, null)).toBe(true);
  });

  it('keeps archiving for site admins', () => {
    for (const viewer of notAdmins) expect(canArchive(viewer)).toBe(false);
    expect(canArchive(admin)).toBe(true);
  });

  it('lets only active members post and comment, site staff included', () => {
    for (const m of [member, moderator, administrator]) {
      expect(canTakePart(m)).toBe(true);
    }
    for (const m of [null, pending, blocked])
      expect(canTakePart(m)).toBe(false);
  });

  it('gives moderation to community staff, site admins and editors in public ones', () => {
    for (const visibility of Object.values(Visibility)) {
      for (const viewer of everyone) {
        for (const m of [moderator, administrator]) {
          expect(canModerate(visibility, viewer, m)).toBe(true);
        }
      }
      expect(canModerate(visibility, admin, null)).toBe(true);
      for (const m of [null, member, pending, blocked]) {
        expect(canModerate(visibility, { role: Role.READER }, m)).toBe(false);
        expect(canModerate(visibility, { role: Role.WRITER }, m)).toBe(false);
        expect(canModerate(visibility, null, m)).toBe(false);
      }
    }
    expect(canModerate(Visibility.PUBLIC, { role: Role.EDITOR }, null)).toBe(
      true,
    );
    expect(canModerate(Visibility.PRIVATE, { role: Role.EDITOR }, null)).toBe(
      false,
    );
    expect(
      canModerate(
        Visibility.PRIVATE,
        { role: Role.EDITOR },
        as(CommunityRole.MODERATOR, Status.BLOCKED),
      ),
    ).toBe(false);
  });

  it('limits lists and search to the communities canRead opens', () => {
    expect(readableCommunities({ id: 'a1', role: Role.ADMIN }).sql).toBe(
      'TRUE',
    );
    expect(readableCommunities(null)).toEqual({
      sql: `c.visibility = 'PUBLIC'`,
      params: {},
    });
    for (const role of [Role.READER, Role.WRITER, Role.EDITOR]) {
      const q = readableCommunities({ id: 'u1', role });
      expect(q.params).toEqual({ viewerId: 'u1' });
      expect(q.sql).toContain(`c.visibility = 'PUBLIC'`);
      expect(q.sql).toContain(`m.status = 'ACTIVE'`);
    }
  });
});
