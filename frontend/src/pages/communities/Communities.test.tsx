import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as categoriesApi from '../../api/categories';
import * as api from '../../api/communities';
import { expectNoAxeViolations } from '../../test/axe';
import { deferred, httpError, page } from '../../test/fixtures';
import { makeUser, renderWithProviders } from '../../test/utils';
import type { CommunityDetail, CommunityMember, Role } from '../../types';
import CommunitiesPage from './CommunitiesPage';
import CommunityPage from './CommunityPage';
import ManageCommunityPage from './ManageCommunityPage';

vi.mock('../../api/communities');
vi.mock('../../api/categories');

const person = (id: string, name: string, role: CommunityMember['role']): CommunityMember => ({
  id,
  name,
  role,
  avatarUrl: null,
  joinedAt: '2026-12-01T10:00:00Z',
});
const OWNER = person('u1', 'Olga Owner', 'ADMINISTRATOR');
const MEMBER = person('u2', 'Max Member', 'MEMBER');

const CAN: CommunityDetail['can'] = {
  read: true,
  seeMembers: false,
  takePart: false,
  moderate: false,
  manage: false,
  archive: false,
};

function community(overrides: Partial<CommunityDetail> = {}): CommunityDetail {
  return {
    id: 'c1',
    name: 'Night Readers',
    slug: 'night-readers',
    description: 'Books after dark.',
    visibility: 'PUBLIC',
    topic: { id: 't1', name: 'Culture', slug: 'culture' },
    memberCount: 2,
    postCount: 1,
    archived: false,
    createdAt: '2026-12-01T10:00:00Z',
    membership: null,
    team: [OWNER],
    can: CAN,
    needsAdministrator: false,
    ...overrides,
  };
}
const joinedAs = (role: CommunityMember['role'], more: Partial<CommunityDetail> = {}) =>
  community({
    membership: { role, status: 'ACTIVE' },
    can: {
      ...CAN,
      seeMembers: true,
      takePart: true,
      moderate: role !== 'MEMBER',
      manage: role === 'ADMINISTRATOR',
    },
    ...more,
  });

const as = (role: Role) => ({ user: makeUser(role), status: 'authenticated' as const });

function show(route: string, auth?: ReturnType<typeof as> | { status: 'loading' }) {
  return renderWithProviders(
    <Routes>
      <Route path="/communities" element={<CommunitiesPage />} />
      <Route path="/communities/:slug" element={<CommunityPage />} />
      <Route path="/communities/:slug/manage" element={<ManageCommunityPage />} />
    </Routes>,
    { auth, route, withRail: true },
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(categoriesApi.listCategories).mockResolvedValue([
    {
      id: 't1',
      name: 'Culture',
      slug: 'culture',
      description: null,
      aiLabel: null,
      articleCount: 1,
    },
  ]);
  vi.mocked(api.listCommunities).mockResolvedValue(page([community()]));
  vi.mocked(api.getCommunity).mockResolvedValue(community());
  vi.mocked(api.listCommunityMembers).mockResolvedValue(page([OWNER, MEMBER]));
  vi.mocked(api.listCommunityPosts).mockResolvedValue(page([]));
});

describe('CommunitiesPage', () => {
  it('lists communities for a visitor, without Joined or New community', async () => {
    const { container } = show('/communities');
    expect(await screen.findByRole('link', { name: 'Night Readers' })).toHaveAttribute(
      'href',
      '/communities/night-readers',
    );
    expect(screen.getByText('2 members')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Joined' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New community' })).not.toBeInTheDocument();
    expect(screen.getByText(/including private ones/)).toBeInTheDocument();
    await expectNoAxeViolations(container);
  });

  it('waits for the session check before asking', () => {
    show('/communities', { status: 'loading' });
    expect(api.listCommunities).not.toHaveBeenCalled();
  });

  it('searches, filters by topic and shows joined ones from the address', async () => {
    const user = userEvent.setup();
    show('/communities?page=3', as('READER'));
    await screen.findByRole('link', { name: 'Night Readers' });
    await user.type(screen.getByRole('searchbox', { name: 'Search communities' }), ' night ');
    await user.click(screen.getByRole('button', { name: 'Search' }));
    await user.selectOptions(screen.getByRole('combobox', { name: 'Filter by topic' }), 'culture');
    await user.click(screen.getByRole('link', { name: 'Joined' }));
    await waitFor(() =>
      expect(api.listCommunities).toHaveBeenLastCalledWith({
        q: 'night',
        topic: 'culture',
        joined: true,
        page: 1,
        limit: 10,
      }),
    );
  });

  it('explains empty results and recovers from an error', async () => {
    vi.mocked(api.listCommunities).mockResolvedValueOnce(page([]));
    const { unmount } = show('/communities?tab=joined', as('READER'));
    expect(await screen.findByText(/haven't joined a community yet/)).toBeInTheDocument();
    unmount();

    vi.mocked(api.listCommunities).mockRejectedValueOnce(httpError(500, 'X', 'Server trouble'));
    show('/communities');
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('link', { name: 'Night Readers' })).toBeInTheDocument();
  });

  it('lets a site admin create one, checking the form first', async () => {
    const user = userEvent.setup();
    vi.mocked(api.createCommunity)
      .mockRejectedValueOnce(httpError(409, 'COMMUNITY_EXISTS', 'That name is taken.'))
      .mockResolvedValueOnce(community());
    show('/communities', as('ADMIN'));
    await user.click(await screen.findByRole('button', { name: 'New community' }));
    await user.click(screen.getByRole('button', { name: 'Create community' }));
    expect(screen.getByText('Choose a topic.')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveFocus();
    expect(api.createCommunity).not.toHaveBeenCalled();

    await user.type(screen.getByRole('textbox', { name: 'Name' }), ' Night Readers ');
    await user.type(screen.getByRole('textbox', { name: 'Description' }), 'Books after dark.');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Topic' }), 't1');
    await user.click(screen.getByRole('button', { name: 'Create community' }));
    expect(await screen.findByText('That name is taken.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Create community' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Night Readers' })).toBeVisible();
    expect(api.createCommunity).toHaveBeenLastCalledWith({
      name: 'Night Readers',
      description: 'Books after dark.',
      categoryId: 't1',
    });
  });
});

describe('CommunityPage', () => {
  const URL = '/communities/night-readers';

  it('asks a visitor to log in and does not request the members', async () => {
    const { container } = show(URL);
    expect(await screen.findByRole('link', { name: 'Log in to join' })).toHaveAttribute(
      'href',
      '/login?next=%2Fcommunities%2Fnight-readers',
    );
    expect(screen.getByRole('link', { name: 'Olga Owner' })).toBeInTheDocument();
    expect(api.listCommunityMembers).not.toHaveBeenCalled();
    await expectNoAxeViolations(container);
  });

  it('joins once, then shows the members', async () => {
    const user = userEvent.setup();
    const answer = deferred<CommunityDetail>();
    vi.mocked(api.joinCommunity).mockReturnValue(answer.promise);
    show(`${URL}?tab=members`, as('READER'));
    const join = await screen.findByRole('button', { name: 'Join' });
    await user.click(join);
    await user.click(join);
    answer.resolve(joinedAs('MEMBER', { memberCount: 3 }));
    expect(await screen.findByRole('link', { name: 'Max Member' })).toBeInTheDocument();
    expect(screen.getByText('3 members')).toBeInTheDocument();
    expect(api.joinCommunity).toHaveBeenCalledTimes(1);
  });

  it('says why joining failed', async () => {
    vi.mocked(api.joinCommunity).mockRejectedValue(
      httpError(403, 'FORBIDDEN', "You can't join this community."),
    );
    show(URL, as('READER'));
    await userEvent.click(await screen.findByRole('button', { name: 'Join' }));
    expect(await screen.findByText("You can't join this community.")).toBeInTheDocument();
  });

  it('asks before leaving', async () => {
    const user = userEvent.setup();
    vi.mocked(api.getCommunity).mockResolvedValueOnce(joinedAs('MODERATOR'));
    vi.mocked(api.leaveCommunity).mockResolvedValue();
    show(URL, as('READER'));
    await user.click(await screen.findByRole('button', { name: 'Leave' }));
    const dialog = screen.getByRole('alertdialog');
    expect(dialog).toHaveTextContent('no longer be a moderator');
    expect(api.leaveCommunity).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole('button', { name: 'Leave' }));
    expect(await screen.findByRole('button', { name: 'Join' })).toBeInTheDocument();
  });

  it('offers the community administrator Manage instead of Leave', async () => {
    vi.mocked(api.getCommunity).mockResolvedValue(joinedAs('ADMINISTRATOR'));
    show(URL, as('READER'));
    expect(await screen.findByRole('link', { name: 'Manage' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Leave' })).not.toBeInTheDocument();
  });

  it('shows a private community to outsiders as closed, and says who can see it', async () => {
    vi.mocked(api.getCommunity).mockResolvedValue(
      community({
        visibility: 'PRIVATE',
        team: [],
        can: { ...CAN, read: false },
      }),
    );
    show(URL, as('READER'));
    expect(await screen.findByText(/This community is private/)).toBeInTheDocument();
    expect(screen.getByText(/site administrators can open it too/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Join' })).not.toBeInTheDocument();
    expect(api.listCommunityMembers).not.toHaveBeenCalled();
  });

  it('cannot be joined when archived', async () => {
    vi.mocked(api.getCommunity).mockResolvedValue(community({ archived: true }));
    show(URL, as('READER'));
    expect(await screen.findByText(/is archived/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Join' })).not.toBeInTheDocument();
  });

  it('says when there is no such community', async () => {
    vi.mocked(api.getCommunity).mockRejectedValue(httpError(404, 'NOT_FOUND', 'Not found'));
    show(URL);
    expect(await screen.findByRole('heading', { name: 'Community not found' })).toBeInTheDocument();
  });
});

describe('ManageCommunityPage', () => {
  const URL = '/communities/night-readers/manage';
  const siteAdminView = (more: Partial<CommunityDetail> = {}) =>
    community({
      can: { ...CAN, seeMembers: true, moderate: true, manage: true, archive: true },
      ...more,
    });

  it('is closed to moderators', async () => {
    vi.mocked(api.getCommunity).mockResolvedValue(joinedAs('MODERATOR'));
    show(URL, as('READER'));
    expect(await screen.findByText("You don't have access to this page")).toBeInTheDocument();
  });

  it('changes a role, and hands the community over after a confirmation', async () => {
    const user = userEvent.setup();
    vi.mocked(api.getCommunity).mockResolvedValue(joinedAs('ADMINISTRATOR'));
    vi.mocked(api.changeCommunityRole).mockResolvedValue({ ...MEMBER, role: 'MODERATOR' });
    vi.mocked(api.transferCommunity).mockResolvedValue(joinedAs('MODERATOR'));
    const { container } = show(URL, as('READER'));

    await user.click(await screen.findByRole('button', { name: 'Make moderator: Max Member' }));
    expect(api.changeCommunityRole).toHaveBeenCalledWith('c1', 'u2', 'MODERATOR');
    await waitFor(() => expect(api.listCommunityMembers).toHaveBeenCalledTimes(2));
    // The administrator's own row has nothing to press.
    expect(screen.queryByRole('button', { name: /Olga Owner/ })).not.toBeInTheDocument();
    await expectNoAxeViolations(container);

    const handOver = screen.getByRole('button', { name: 'Hand over to Max Member' });
    await waitFor(() => expect(handOver).toBeEnabled());
    await user.click(handOver);
    const dialog = screen.getByRole('alertdialog');
    expect(dialog).toHaveTextContent('you become a moderator');
    expect(api.transferCommunity).not.toHaveBeenCalled();
    vi.mocked(api.getCommunity).mockResolvedValue(joinedAs('MODERATOR'));
    await user.click(within(dialog).getByRole('button', { name: 'Hand over' }));
    expect(api.transferCommunity).toHaveBeenCalledWith('c1', 'u2');
    // No longer in charge, so back to the community.
    expect(await screen.findByRole('button', { name: 'Leave' })).toBeInTheDocument();
  });

  it('keeps the dialog open with the reason when handing over fails', async () => {
    const user = userEvent.setup();
    vi.mocked(api.getCommunity).mockResolvedValue(siteAdminView());
    vi.mocked(api.transferCommunity).mockRejectedValue(
      httpError(409, 'ACCOUNT_DEACTIVATED', 'That account is deactivated.'),
    );
    show(URL, as('ADMIN'));
    await user.click(await screen.findByRole('button', { name: 'Hand over to Max Member' }));
    const dialog = screen.getByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Hand over' }));
    expect(await within(dialog).findByText('That account is deactivated.')).toBeInTheDocument();
  });

  it('saves the details, with archiving only for site admins', async () => {
    const user = userEvent.setup();
    vi.mocked(api.getCommunity).mockResolvedValue(joinedAs('ADMINISTRATOR'));
    vi.mocked(api.updateCommunity).mockResolvedValue(
      joinedAs('ADMINISTRATOR', { name: 'Late Readers' }),
    );
    show(`${URL}?tab=details`, as('READER'));
    const name = await screen.findByRole('textbox', { name: 'Name' });
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Topic' })).toHaveValue('t1'));
    await user.clear(name);
    await user.type(name, 'Late Readers');
    await user.click(screen.getByRole('button', { name: 'Save details' }));
    expect(api.updateCommunity).toHaveBeenCalledWith('c1', {
      name: 'Late Readers',
      description: 'Books after dark.',
      categoryId: 't1',
    });
    expect(await screen.findByRole('link', { name: 'Late Readers' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Archive community' })).not.toBeInTheDocument();
  });

  it('archives after a confirmation, then offers only Reopen', async () => {
    const user = userEvent.setup();
    vi.mocked(api.getCommunity).mockResolvedValue(siteAdminView());
    vi.mocked(api.updateCommunity).mockResolvedValue(siteAdminView({ archived: true }));
    show(`${URL}?tab=details`, as('ADMIN'));
    await user.click(await screen.findByRole('button', { name: 'Archive community' }));
    await user.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Archive' }),
    );
    expect(await screen.findByRole('button', { name: 'Reopen community' })).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Name' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('link', { name: 'Members' }));
    expect(await screen.findByText('Max Member')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Hand over/ })).not.toBeInTheDocument();
  });
});
