import { Role } from '../../common/enums/role.enum';
import {
  canArchive,
  canManage,
  canRead,
  canSeeMembers,
  Membership,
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
});
