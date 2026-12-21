import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as categoriesApi from '../../api/categories';
import * as api from '../../api/communities';
import { expectNoAxeViolations } from '../../test/axe';
import { makeComment } from '../../test/comments';
import { deferred, httpError, page } from '../../test/fixtures';
import { makeUser, renderWithProviders } from '../../test/utils';
import type { CommunityDetail, CommunityPostDetail, CommunityPostSummary } from '../../types';
import CommunitiesPage from './CommunitiesPage';
import CommunityPage from './CommunityPage';
import NewPostPage from './NewPostPage';
import PostPage from './PostPage';

vi.mock('../../api/communities');
vi.mock('../../api/categories');

const me = makeUser('READER', { id: 'me', name: 'Max Member' });
const author = (id: string, name: string) => ({ id, name, avatarUrl: null });
const base = {
  id: 'p1',
  state: 'VISIBLE' as const,
  author: author('wanda', 'Wanda Writer'),
  community: { id: 'c1', name: 'Night Readers', slug: 'night-readers', archived: false },
  commentCount: 1,
  createdAt: '2026-12-20T10:00:00Z',
  editedAt: null,
  lastActivityAt: '2026-12-20T10:00:00Z',
};
const row = (more: Partial<CommunityPostSummary> = {}): CommunityPostSummary => ({
  ...base,
  title: 'Night trains',
  excerpt: 'Who has taken the sleeper?',
  headline: null,
  ...more,
});
const READ = { comment: false, edit: false, remove: false, moderate: false };
const post = (more: Partial<CommunityPostDetail> = {}): CommunityPostDetail => ({
  ...base,
  title: 'Night trains',
  body: 'Who has taken the sleeper?',
  can: { ...READ, comment: true },
  ...more,
});
const mine = (more: Partial<CommunityPostDetail> = {}) =>
  post({
    author: author('me', me.name),
    can: { ...READ, comment: true, edit: true, remove: true },
    ...more,
  });

function community(takePart: boolean, more: Partial<CommunityDetail> = {}): CommunityDetail {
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
    membership: takePart ? { role: 'MEMBER', status: 'ACTIVE' } : null,
    team: [],
    can: {
      read: true,
      seeMembers: takePart,
      takePart,
      moderate: false,
      manage: false,
      archive: false,
    },
    needsAdministrator: false,
    ...more,
  };
}

const HOME = '/communities/night-readers';
const POST = `${HOME}/posts/p1`;

function show(route: string, loggedIn = true) {
  return renderWithProviders(
    <Routes>
      <Route path="/communities" element={<CommunitiesPage />} />
      <Route path="/communities/:slug" element={<CommunityPage />} />
      <Route path="/communities/:slug/new" element={<NewPostPage />} />
      <Route path="/communities/:slug/posts/:id" element={<PostPage />} />
    </Routes>,
    {
      route,
      withRail: true,
      auth: loggedIn ? { user: me, status: 'authenticated' } : undefined,
    },
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(categoriesApi.listCategories).mockResolvedValue([]);
  vi.mocked(api.listCommunities).mockResolvedValue(page([community(true)]));
  vi.mocked(api.getCommunity).mockResolvedValue(community(true));
  vi.mocked(api.listCommunityPosts).mockResolvedValue(page([row()]));
  vi.mocked(api.searchPosts).mockResolvedValue(page([row()]));
  vi.mocked(api.getPost).mockResolvedValue(post());
  vi.mocked(api.listPostComments).mockResolvedValue(page([]));
});

describe('the feed of a community', () => {
  it('shows posts with their author, date and comments', async () => {
    const { container } = show(HOME, false);
    expect(await screen.findByRole('link', { name: 'Night trains' })).toHaveAttribute('href', POST);
    expect(screen.getByRole('link', { name: 'Wanda Writer' })).toHaveAttribute(
      'href',
      '/author/wanda',
    );
    expect(container.querySelector('time')).toHaveAttribute('datetime', base.createdAt);
    expect(screen.getByText('1 comment')).toBeInTheDocument();
    await expectNoAxeViolations(container);
  });

  it('offers New post to members only', async () => {
    const { unmount } = show(HOME);
    expect(await screen.findByRole('link', { name: 'New post' })).toHaveAttribute(
      'href',
      `${HOME}/new`,
    );
    unmount();
    vi.mocked(api.getCommunity).mockResolvedValue(community(false));
    show(HOME);
    await screen.findByRole('link', { name: 'Night trains' });
    expect(screen.queryByRole('link', { name: 'New post' })).not.toBeInTheDocument();
  });

  it('searches, marks the words found, sorts and turns pages', async () => {
    const user = userEvent.setup();
    vi.mocked(api.listCommunityPosts).mockResolvedValue(
      page([row({ headline: 'the «sleeper» <b>' })], 1, 3),
    );
    const { container } = show(HOME);
    await user.type(await screen.findByRole('searchbox', { name: 'Search posts' }), ' sleeper ');
    await user.click(screen.getByRole('button', { name: 'Search' }));
    const asked = () => vi.mocked(api.listCommunityPosts).mock.lastCall;
    await waitFor(() =>
      expect(asked()).toEqual(['c1', { q: 'sleeper', sort: 'relevance', page: 1, limit: 10 }]),
    );
    expect(container.querySelector('mark')).toHaveTextContent('sleeper');
    expect(screen.getByText(/<b>/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /next/i }));
    await waitFor(() => expect(asked()?.[1].page).toBe(2));
    await user.selectOptions(screen.getByRole('combobox', { name: 'Sort by' }), 'active');
    await waitFor(() =>
      expect(asked()?.[1]).toEqual({ q: 'sleeper', sort: 'active', page: 1, limit: 10 }),
    );
  });

  it('explains an empty feed, an empty search and an error', async () => {
    vi.mocked(api.listCommunityPosts).mockResolvedValue(page([]));
    const first = show(HOME);
    expect(await screen.findByText('No posts yet. Write the first one.')).toBeInTheDocument();
    first.unmount();
    const second = show(`${HOME}?q=volcano`);
    await userEvent.click(await screen.findByRole('button', { name: 'Clear search' }));
    expect(await screen.findByText('No posts yet. Write the first one.')).toBeInTheDocument();
    second.unmount();
    vi.mocked(api.listCommunityPosts).mockRejectedValueOnce(httpError(500, 'X', 'Server trouble'));
    vi.mocked(api.listCommunityPosts).mockResolvedValue(page([row()]));
    show(HOME);
    await userEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('link', { name: 'Night trains' })).toBeInTheDocument();
  });

  it('asks for no posts of a private community the person is not in', async () => {
    const closed = community(false, { visibility: 'PRIVATE', postCount: null });
    vi.mocked(api.getCommunity).mockResolvedValue({
      ...closed,
      can: { ...closed.can, read: false },
    });
    show(HOME);
    expect(await screen.findByText(/This community is private/)).toBeInTheDocument();
    expect(api.listCommunityPosts).not.toHaveBeenCalled();
    expect(screen.queryByText(/\d post/)).not.toBeInTheDocument();
  });
});

describe('searching posts in every community', () => {
  it('filters by community and names it on every row', async () => {
    const user = userEvent.setup();
    const { container } = show('/communities?tab=posts&q=train');
    expect(await screen.findByRole('link', { name: 'Night Readers' })).toHaveAttribute(
      'href',
      HOME,
    );
    expect(api.searchPosts).toHaveBeenLastCalledWith(
      expect.objectContaining({ q: 'train', communityId: '' }),
    );
    await screen.findByRole('option', { name: 'Night Readers' });
    await user.selectOptions(screen.getByRole('combobox', { name: 'Community' }), 'c1');
    await waitFor(() =>
      expect(api.searchPosts).toHaveBeenLastCalledWith({
        q: 'train',
        sort: 'relevance',
        page: 1,
        limit: 10,
        communityId: 'c1',
      }),
    );
    await expectNoAxeViolations(container);
  });
});

describe('NewPostPage', () => {
  it('checks the text, posts once and opens the post', async () => {
    const user = userEvent.setup();
    const answer = deferred<CommunityPostDetail>();
    vi.mocked(api.createPost).mockReturnValue(answer.promise);
    const { container } = show(`${HOME}/new`);
    const send = await screen.findByRole('button', { name: 'Post' });
    await user.click(send);
    expect(screen.getByRole('textbox', { name: 'Title' })).toHaveFocus();
    expect(api.createPost).not.toHaveBeenCalled();
    await expectNoAxeViolations(container);

    await user.type(screen.getByRole('textbox', { name: 'Title' }), ' Night trains ');
    await user.type(screen.getByRole('textbox', { name: 'Text' }), 'Who has?');
    await user.dblClick(send);
    expect(api.createPost).toHaveBeenCalledTimes(1);
    expect(api.createPost).toHaveBeenCalledWith('c1', { title: 'Night trains', body: 'Who has?' });
    answer.resolve(mine());
    expect(await screen.findByRole('heading', { level: 1, name: 'Night trains' })).toBeVisible();
  });

  it('keeps the text when posting fails', async () => {
    const user = userEvent.setup();
    vi.mocked(api.createPost).mockRejectedValue(httpError(409, 'X', 'This community is archived.'));
    show(`${HOME}/new`);
    await user.type(await screen.findByRole('textbox', { name: 'Title' }), 'Night trains');
    await user.type(screen.getByRole('textbox', { name: 'Text' }), 'Who has?');
    await user.click(screen.getByRole('button', { name: 'Post' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('This community is archived.');
    expect(screen.getByRole('textbox', { name: 'Text' })).toHaveValue('Who has?');
  });

  it('sends people who are not members to the community', async () => {
    vi.mocked(api.getCommunity).mockResolvedValue(community(false));
    show(`${HOME}/new`);
    expect(await screen.findByText(/Only members can post/)).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });
});

describe('PostPage', () => {
  it('lets a visitor read, and asks them to log in to comment', async () => {
    vi.mocked(api.getPost).mockResolvedValue(post({ can: READ }));
    const { container } = show(POST, false);
    expect(await screen.findByRole('heading', { level: 1, name: 'Night trains' })).toBeVisible();
    expect(screen.getByRole('link', { name: /Log in to join/ })).toHaveAttribute(
      'href',
      `/login?next=${encodeURIComponent(POST)}`,
    );
    expect(screen.queryByRole('button', { name: /post$/ })).not.toBeInTheDocument();
    await screen.findByText('No comments yet.');
    await expectNoAxeViolations(container);
  });

  it('tells people who are not members, and everyone in an archived community, why they cannot comment', async () => {
    vi.mocked(api.getPost).mockResolvedValue(post({ can: READ }));
    const { unmount } = show(POST);
    expect(await screen.findByText(/Only members can comment/)).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    unmount();
    vi.mocked(api.getPost).mockResolvedValue(
      post({ can: READ, community: { ...base.community, archived: true } }),
    );
    show(POST);
    expect(await screen.findByText(/comments are closed/)).toBeInTheDocument();
  });

  it('edits the own post', async () => {
    const user = userEvent.setup();
    vi.mocked(api.getPost).mockResolvedValue(mine());
    vi.mocked(api.updatePost).mockResolvedValue(
      mine({ title: 'Day trains', editedAt: '2026-12-20T11:00:00Z' }),
    );
    show(POST);
    await user.click(await screen.findByRole('button', { name: 'Edit post' }));
    const title = screen.getByRole('textbox', { name: 'Title' });
    await user.clear(title);
    await user.type(title, 'Day trains');
    await user.click(screen.getByRole('button', { name: 'Save post' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Day trains' })).toBeVisible();
    expect(screen.getByText('Edited')).toBeInTheDocument();
    expect(api.updatePost).toHaveBeenCalledWith('p1', {
      title: 'Day trains',
      body: 'Who has taken the sleeper?',
    });
  });

  it('deletes after a confirmation, then shows the community', async () => {
    const user = userEvent.setup();
    vi.mocked(api.getPost).mockResolvedValue(mine());
    vi.mocked(api.deletePost)
      .mockRejectedValueOnce(httpError(500, 'X', 'Server trouble'))
      .mockResolvedValueOnce();
    show(POST);
    await user.click(await screen.findByRole('button', { name: 'Delete post' }));
    const dialog = screen.getByRole('alertdialog');
    expect(api.deletePost).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole('button', { name: 'Delete post' }));
    expect(await within(dialog).findByText('Server trouble')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Delete post' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Night Readers' })).toBeVisible();
  });

  it('lets a moderator hide and restore', async () => {
    const user = userEvent.setup();
    const can = { ...READ, remove: true, moderate: true };
    vi.mocked(api.getPost).mockResolvedValue(post({ can }));
    vi.mocked(api.moderatePost).mockResolvedValueOnce(post({ can, state: 'HIDDEN' }));
    vi.mocked(api.moderatePost).mockResolvedValueOnce(post({ can }));
    show(POST);
    await user.click(await screen.findByRole('button', { name: 'Hide post' }));
    expect(await screen.findByText(/Other people can't read it/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Restore post' }));
    expect(await screen.findByRole('button', { name: 'Hide post' })).toBeInTheDocument();
    expect(vi.mocked(api.moderatePost).mock.calls).toEqual([
      ['p1', 'HIDDEN'],
      ['p1', 'VISIBLE'],
    ]);
  });

  it('shows only a notice for a removed post, and asks for no comments', async () => {
    vi.mocked(api.getPost).mockResolvedValue(
      post({ state: 'HIDDEN', title: null, body: null, can: READ }),
    );
    show(POST);
    expect(await screen.findByText('A moderator removed this post.')).toBeInTheDocument();
    expect(api.listPostComments).not.toHaveBeenCalled();
  });

  it('says when there is no such post, without telling whether it is private', async () => {
    vi.mocked(api.getPost).mockRejectedValue(httpError(404, 'NOT_FOUND', 'Post not found.'));
    show(POST);
    expect(await screen.findByRole('heading', { name: 'Post not found' })).toBeInTheDocument();
  });

  describe('comments', () => {
    const own = makeComment({ id: 'k1', body: 'Last spring.', author: author('me', me.name) });
    const other = makeComment({ id: 'k2', body: 'Never.', author: author('olga', 'Olga') });

    it('edits only the own comment', async () => {
      const user = userEvent.setup();
      vi.mocked(api.listPostComments).mockResolvedValue(page([own, other]));
      vi.mocked(api.updatePostComment).mockResolvedValue({
        ...own,
        body: 'Last winter.',
        editedAt: '2026-12-20T11:00:00Z',
      });
      show(POST);
      await user.click(await screen.findByRole('button', { name: 'Edit your comment' }));
      const field = screen.getByRole('textbox', { name: 'Edit your comment' });
      expect(field).toHaveValue('Last spring.');
      await user.clear(field);
      await user.type(field, 'Last winter.');
      await user.click(screen.getByRole('button', { name: 'Save comment' }));
      expect(await screen.findByText('Last winter.')).toBeInTheDocument();
      expect(screen.getByText('Edited')).toBeInTheDocument();
      expect(api.updatePostComment).toHaveBeenCalledWith('k1', 'Last winter.');
    });

    it('replies, and lists a repeated submission once', async () => {
      const user = userEvent.setup();
      vi.mocked(api.listPostComments).mockResolvedValue(page([other]));
      const reply = makeComment({ id: 'k3', parentId: 'k2', body: 'Try it!' });
      vi.mocked(api.commentOnPost).mockResolvedValue(reply);
      show(POST);
      for (let i = 0; i < 2; i++) {
        await user.click(await screen.findByRole('button', { name: 'Reply to Olga' }));
        await user.type(screen.getByRole('textbox', { name: 'Reply to Olga' }), 'Try it!');
        await user.click(screen.getByRole('button', { name: 'Post reply' }));
        await waitFor(() =>
          expect(screen.queryByRole('textbox', { name: 'Reply to Olga' })).not.toBeInTheDocument(),
        );
      }
      expect(api.commentOnPost).toHaveBeenLastCalledWith('p1', { body: 'Try it!', parentId: 'k2' });
      expect(screen.getAllByText('Try it!')).toHaveLength(1);
      expect(screen.getByRole('heading', { name: 'Comments (2)' })).toBeInTheDocument();
    });

    it('keeps the count right while a moderator hides, then deletes', async () => {
      const user = userEvent.setup();
      vi.mocked(api.getPost).mockResolvedValue(post({ can: { ...READ, moderate: true } }));
      vi.mocked(api.listPostComments).mockResolvedValue(page([other]));
      vi.mocked(api.moderatePostComment).mockResolvedValue({ ...other, state: 'HIDDEN' });
      vi.mocked(api.deletePostComment).mockResolvedValue();
      show(POST);
      await user.click(await screen.findByRole('button', { name: 'Hide comment by Olga' }));
      expect(await screen.findByText(/Removed by a moderator/)).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: 'Comments' })).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Delete comment by Olga' }));
      await user.click(
        within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete comment' }),
      );
      expect(await screen.findByText('Comment deleted')).toBeInTheDocument();
    });

    it('opens at the comment a notification links to', async () => {
      vi.mocked(api.listPostComments).mockResolvedValue(
        page([{ ...other, replies: [{ ...own, parentId: 'k2' }] }]),
      );
      show(`${POST}#comment-k1`);
      await screen.findByText('Last spring.');
      await waitFor(() => expect(document.getElementById('comment-k1')).toHaveFocus());
    });
  });
});
