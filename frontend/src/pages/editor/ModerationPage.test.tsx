import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as commentsApi from '../../api/comments';
import { makeComment } from '../../test/comments';
import { httpError, page } from '../../test/fixtures';
import { makeUser, renderWithProviders } from '../../test/utils';
import type { ModerationComment } from '../../types';
import ModerationPage from './ModerationPage';
import { expectNoAxeViolations } from '../../test/axe';

vi.mock('../../api/comments', () => ({
  listModerationComments: vi.fn(),
  moderateComment: vi.fn(),
  deleteComment: vi.fn(),
}));

const article = { id: 'art-1', title: 'Learning to read slowly', slug: 'learning' };
const visible: ModerationComment = { ...makeComment({ id: 'c-1', body: 'Rude words' }), article };
const hidden: ModerationComment = {
  ...makeComment({
    id: 'c-2',
    state: 'HIDDEN',
    body: null,
    author: { id: 'u-2', name: 'Sam Second', avatarUrl: null },
  }),
  article,
};

function renderPage(route = '/editor/moderation') {
  return renderWithProviders(<ModerationPage />, {
    route,
    auth: { user: makeUser('EDITOR'), status: 'authenticated' },
  });
}

describe('ModerationPage', () => {
  beforeEach(() => {
    vi.mocked(commentsApi.listModerationComments)
      .mockReset()
      .mockResolvedValue(page([visible, hidden]));
    vi.mocked(commentsApi.moderateComment).mockReset();
    vi.mocked(commentsApi.deleteComment).mockReset();
  });

  it('lists comments with their story, author and state in text', async () => {
    renderPage();
    const list = await screen.findByRole('list', { name: 'Comments' });
    const [first, second] = within(list).getAllByRole('listitem');
    expect(within(first).getByRole('link', { name: 'Learning to read slowly' })).toHaveAttribute(
      'href',
      '/article/learning',
    );
    expect(first).toHaveTextContent('Rae Reader');
    expect(first).toHaveTextContent('Visible');
    expect(first).toHaveTextContent('Rude words');
    expect(second).toHaveTextContent('Hidden');
    expect(second).toHaveTextContent('Removed by a moderator');
    expect(screen.getByRole('heading', { name: 'Moderation (2)' })).toBeInTheDocument();
    await expectNoAxeViolations(document.body);
  });

  it('filters by state from the URL', async () => {
    renderPage('/editor/moderation?state=hidden');
    await screen.findByRole('list', { name: 'Comments' });
    expect(commentsApi.listModerationComments).toHaveBeenCalledWith({
      state: 'HIDDEN',
      page: 1,
      limit: 20,
    });
    expect(screen.getByRole('link', { name: 'Hidden' })).toHaveAttribute('aria-current', 'page');
  });

  it('hides and restores comments', async () => {
    const user = userEvent.setup();
    vi.mocked(commentsApi.moderateComment)
      .mockResolvedValueOnce({ ...visible, state: 'HIDDEN', body: null })
      .mockResolvedValueOnce({ ...hidden, state: 'VISIBLE', body: 'Back again' });
    renderPage();
    await screen.findByText('Rude words');

    await user.click(screen.getByRole('button', { name: 'Hide comment by Rae Reader' }));
    expect(commentsApi.moderateComment).toHaveBeenCalledWith('c-1', 'HIDDEN');
    await waitFor(() => expect(screen.queryByText('Rude words')).not.toBeInTheDocument());
    expect(
      screen.getByRole('button', { name: 'Restore comment by Rae Reader' }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Restore comment by Sam Second' }));
    expect(commentsApi.moderateComment).toHaveBeenLastCalledWith('c-2', 'VISIBLE');
    expect(await screen.findByText('Back again')).toBeInTheDocument();
  });

  it('shows a row error when hiding fails', async () => {
    const user = userEvent.setup();
    vi.mocked(commentsApi.moderateComment).mockRejectedValue(httpError(500, 'X', ''));
    renderPage();
    await screen.findByText('Rude words');
    await user.click(screen.getByRole('button', { name: 'Hide comment by Rae Reader' }));
    expect(await screen.findByText("Couldn't hide the comment. Try again.")).toBeInTheDocument();
    expect(screen.getByText('Rude words')).toBeInTheDocument();
  });

  it('deletes only after confirming', async () => {
    const user = userEvent.setup();
    vi.mocked(commentsApi.deleteComment).mockResolvedValue();
    renderPage();
    await screen.findByText('Rude words');
    await user.click(screen.getByRole('button', { name: 'Delete comment by Rae Reader' }));
    const dialog = screen.getByRole('alertdialog', { name: 'Delete comment?' });
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(commentsApi.deleteComment).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Delete comment by Rae Reader' }));
    await user.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete comment' }),
    );
    expect(commentsApi.deleteComment).toHaveBeenCalledWith('c-1');
    expect(
      await screen.findByText('Comment deleted', { selector: '.comment-removed' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Delete comment by Rae Reader' }),
    ).not.toBeInTheDocument();
  });
});
