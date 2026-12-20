import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as commentsApi from '../../api/comments';
import { makeComment } from '../../test/comments';
import { httpError, page } from '../../test/fixtures';
import { makeUser, renderWithProviders } from '../../test/utils';
import { CommentsSection } from './CommentsSection';

vi.mock('../../api/comments', () => ({
  listComments: vi.fn(),
  postComment: vi.fn(),
  deleteComment: vi.fn(),
  moderateComment: vi.fn(),
}));

const reader = makeUser('READER', { id: 'reader-1', name: 'Rae Reader' });
const editor = makeUser('EDITOR', { id: 'editor-1', name: 'Eve Editor' });

function renderSection(
  auth?: { user: ReturnType<typeof makeUser> },
  initialCount = 2,
  route = '/',
) {
  return renderWithProviders(
    <CommentsSection articleId="art-1" articlePath="/article/slow" initialCount={initialCount} />,
    { route, auth: auth ? { ...auth, status: 'authenticated' } : undefined },
  );
}

const first = makeComment({
  id: 'c-1',
  body: 'Lovely piece.',
  author: { id: 'reader-1', name: 'Rae Reader', avatarUrl: null },
  replies: [
    makeComment({
      id: 'c-1r',
      parentId: 'c-1',
      body: 'Agreed!',
      author: { id: 'other-1', name: 'Olu Other', avatarUrl: null },
    }),
  ],
});
const second = makeComment({
  id: 'c-2',
  body: 'Not convinced.',
  author: { id: 'other-2', name: 'Sam Second', avatarUrl: null },
});

describe('CommentsSection', () => {
  beforeEach(() => {
    vi.mocked(commentsApi.listComments)
      .mockReset()
      .mockResolvedValue(page([first, second]));
    vi.mocked(commentsApi.postComment).mockReset();
    vi.mocked(commentsApi.deleteComment).mockReset();
    vi.mocked(commentsApi.moderateComment).mockReset();
  });

  it('asks logged-out readers to log in to join the conversation', async () => {
    renderSection();
    expect(await screen.findByText('Lovely piece.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Log in to join the conversation' })).toHaveAttribute(
      'href',
      '/login?next=%2Farticle%2Fslow',
    );
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Reply/ })).not.toBeInTheDocument();
  });

  it('shows placeholders for hidden and deleted comments', async () => {
    vi.mocked(commentsApi.listComments).mockResolvedValue(
      page([
        makeComment({ id: 'h', state: 'HIDDEN', body: null }),
        makeComment({ id: 'd', state: 'DELETED', body: null }),
      ]),
    );
    renderSection();
    expect(await screen.findByText('Removed by a moderator')).toBeInTheDocument();
    expect(screen.getByText('Comment deleted')).toBeInTheDocument();
  });

  it('posts a comment, adds it to the top and counts it', async () => {
    const user = userEvent.setup();
    vi.mocked(commentsApi.postComment).mockResolvedValue(
      makeComment({ id: 'c-new', body: 'Great read', author: { ...reader, avatarUrl: null } }),
    );
    renderSection({ user: reader });
    await screen.findByText('Lovely piece.');
    expect(screen.getByRole('heading', { name: 'Comments (2)' })).toBeInTheDocument();

    const box = screen.getByRole('textbox', { name: 'Add a comment' });
    await user.type(box, 'Great read');
    expect(screen.getByText('10 / 2,000 characters')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Post comment' }));

    expect(commentsApi.postComment).toHaveBeenCalledWith('art-1', { body: 'Great read' });
    const list = screen.getByRole('list', { name: 'Comments' });
    await waitFor(() =>
      expect(within(list).getAllByRole('listitem')[0]).toHaveTextContent('Great read'),
    );
    expect(box).toHaveValue('');
    expect(screen.getByRole('heading', { name: 'Comments (3)' })).toBeInTheDocument();
  });

  it('checks for an empty comment before posting', async () => {
    const user = userEvent.setup();
    renderSection({ user: reader });
    await screen.findByText('Lovely piece.');
    await user.click(screen.getByRole('button', { name: 'Post comment' }));
    expect(screen.getByText('Write something before you post.')).toBeInTheDocument();
    expect(commentsApi.postComment).not.toHaveBeenCalled();
  });

  it('replies one level deep with the Reply toggle', async () => {
    const user = userEvent.setup();
    vi.mocked(commentsApi.postComment).mockResolvedValue(
      makeComment({ id: 'c-2r', parentId: 'c-2', body: 'Fair point', author: { ...reader } }),
    );
    renderSection({ user: reader });
    await screen.findByText('Not convinced.');

    // Replies themselves can't be replied to.
    const replies = screen.getByRole('list', { name: 'Replies to Rae Reader' });
    expect(within(replies).queryByRole('button', { name: /Reply/ })).not.toBeInTheDocument();

    const toggle = screen.getByRole('button', { name: 'Reply to Sam Second' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const box = screen.getByRole('textbox', { name: 'Reply to Sam Second' });
    expect(box).toHaveFocus();
    await user.type(box, 'Fair point');
    await user.click(screen.getByRole('button', { name: 'Post reply' }));

    expect(commentsApi.postComment).toHaveBeenCalledWith('art-1', {
      body: 'Fair point',
      parentId: 'c-2',
    });
    const newReplies = await screen.findByRole('list', { name: 'Replies to Sam Second' });
    expect(newReplies).toHaveTextContent('Fair point');
    expect(screen.queryByRole('textbox', { name: 'Reply to Sam Second' })).not.toBeInTheDocument();
  });

  it('deletes your own comment after confirming', async () => {
    const user = userEvent.setup();
    vi.mocked(commentsApi.deleteComment).mockResolvedValue();
    renderSection({ user: reader });
    await screen.findByText('Lovely piece.');
    // Only your own comment has Delete for a reader.
    expect(screen.getAllByRole('button', { name: /^Delete/ })).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Delete your comment' }));
    const dialog = screen.getByRole('alertdialog', { name: 'Delete comment?' });
    await user.click(within(dialog).getByRole('button', { name: 'Delete comment' }));
    expect(commentsApi.deleteComment).toHaveBeenCalledWith('c-1');
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(screen.queryByText('Lovely piece.')).not.toBeInTheDocument();
    expect(screen.getByText('Comment deleted')).toBeInTheDocument();
    // Replies stay.
    expect(screen.getByText('Agreed!')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Comments (1)' })).toBeInTheDocument();
  });

  it('lets editors hide and restore a comment inline', async () => {
    const user = userEvent.setup();
    vi.mocked(commentsApi.moderateComment)
      .mockResolvedValueOnce({ ...second, state: 'HIDDEN', body: null })
      .mockResolvedValueOnce({ ...second, state: 'VISIBLE' });
    renderSection({ user: editor });
    await screen.findByText('Not convinced.');

    await user.click(screen.getByRole('button', { name: 'Hide comment by Sam Second' }));
    expect(commentsApi.moderateComment).toHaveBeenCalledWith('c-2', 'HIDDEN');
    expect(await screen.findByText('Removed by a moderator')).toBeInTheDocument();
    expect(screen.queryByText('Not convinced.')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Restore comment by Sam Second' }));
    expect(commentsApi.moderateComment).toHaveBeenLastCalledWith('c-2', 'VISIBLE');
    expect(await screen.findByText('Not convinced.')).toBeInTheDocument();
  });

  it('readers get no moderation controls', async () => {
    renderSection({ user: reader });
    await screen.findByText('Lovely piece.');
    expect(screen.queryByRole('button', { name: /^Hide/ })).not.toBeInTheDocument();
  });

  it('explains rate limits and keeps the text', async () => {
    const user = userEvent.setup();
    vi.mocked(commentsApi.postComment).mockRejectedValue(httpError(429, 'TOO_MANY_REQUESTS', ''));
    renderSection({ user: reader });
    await screen.findByText('Lovely piece.');
    const box = screen.getByRole('textbox', { name: 'Add a comment' });
    await user.type(box, 'Again');
    await user.click(screen.getByRole('button', { name: 'Post comment' }));
    expect(
      await screen.findByText("You're commenting too quickly. Wait a minute and try again."),
    ).toBeInTheDocument();
    expect(box).toHaveValue('Again');
  });

  it('says when comments are closed and removes the composer', async () => {
    const user = userEvent.setup();
    vi.mocked(commentsApi.postComment).mockRejectedValue(
      httpError(409, 'COMMENTS_CLOSED', 'Comments are off.'),
    );
    renderSection({ user: reader });
    await screen.findByText('Lovely piece.');
    await user.type(screen.getByRole('textbox', { name: 'Add a comment' }), 'Hello');
    await user.click(screen.getByRole('button', { name: 'Post comment' }));
    expect(await screen.findByText('Comments are closed on this story.')).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Add a comment' })).not.toBeInTheDocument();
  });

  it('loads more comments', async () => {
    const user = userEvent.setup();
    vi.mocked(commentsApi.listComments)
      .mockResolvedValueOnce(page([first], 1, 2))
      .mockResolvedValueOnce(page([second], 2, 2));
    renderSection();
    await screen.findByText('Lovely piece.');
    await user.click(screen.getByRole('button', { name: 'Load more comments' }));
    expect(await screen.findByText('Not convinced.')).toBeInTheDocument();
    expect(commentsApi.listComments).toHaveBeenLastCalledWith('art-1', { page: 2, limit: 10 });
    expect(screen.queryByRole('button', { name: 'Load more comments' })).not.toBeInTheDocument();
  });

  describe('opened from a comment link', () => {
    const scrollIntoView = vi.fn();
    beforeEach(() => {
      scrollIntoView.mockReset();
      Element.prototype.scrollIntoView = scrollIntoView;
    });
    afterEach(() => {
      delete (Element.prototype as Partial<Element>).scrollIntoView;
    });

    it('goes to the linked comment, including a reply', async () => {
      renderSection(undefined, 2, '/article/slow#comment-c-1r');
      const reply = (await screen.findByText('Agreed!')).closest('li')!;
      await waitFor(() => expect(reply).toHaveFocus());
      expect(reply).toHaveAttribute('id', 'comment-c-1r');
      expect(reply).toHaveAttribute('data-linked', 'true');
      expect(scrollIntoView.mock.contexts).toEqual([reply]);
    });

    it('fetches older pages until it finds the comment, then "Load more" carries on', async () => {
      const user = userEvent.setup();
      vi.mocked(commentsApi.listComments)
        .mockResolvedValueOnce(page([first], 1, 3))
        .mockResolvedValueOnce(page([second], 2, 3))
        .mockResolvedValueOnce(page([makeComment({ id: 'c-3', body: 'Oldest.' })], 3, 3));
      renderSection(undefined, 3, '/article/slow#comment-c-2');
      const target = (await screen.findByText('Not convinced.')).closest('li')!;
      await waitFor(() => expect(target).toHaveFocus());
      expect(commentsApi.listComments).toHaveBeenCalledTimes(2);

      await user.click(screen.getByRole('button', { name: 'Load more comments' }));
      expect(await screen.findByText('Oldest.')).toBeInTheDocument();
      expect(commentsApi.listComments).toHaveBeenLastCalledWith('art-1', { page: 3, limit: 50 });
    });

    it('stops at the comments section when the comment is gone', async () => {
      renderSection(undefined, 2, '/article/slow#comment-missing');
      await screen.findByText('Lovely piece.');
      const section = screen.getByRole('region', { name: /^Comments/ });
      await waitFor(() => expect(section).toHaveFocus());
      expect(document.querySelector('[data-linked]')).toBeNull();
    });

    it('does not search forever for a missing comment', async () => {
      vi.mocked(commentsApi.listComments).mockImplementation((_id, q) =>
        Promise.resolve(page([makeComment({ id: `p-${q?.page}` })], q?.page, 99)),
      );
      renderSection(undefined, 2, '/article/slow#comment-missing');
      await waitFor(() => expect(scrollIntoView).toHaveBeenCalled());
      expect(commentsApi.listComments).toHaveBeenCalledTimes(4);
    });

    it('leaves the page where it is without a comment link', async () => {
      renderSection(undefined, 2, '/article/slow#article-title');
      await screen.findByText('Lovely piece.');
      expect(scrollIntoView).not.toHaveBeenCalled();
      expect(commentsApi.listComments).toHaveBeenCalledWith('art-1', { page: 1, limit: 10 });
    });
  });
});
