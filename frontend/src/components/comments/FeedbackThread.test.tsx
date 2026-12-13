import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as commentsApi from '../../api/comments';
import { makeComment } from '../../test/comments';
import { httpError } from '../../test/fixtures';
import { makeUser, renderWithProviders } from '../../test/utils';
import { FeedbackThread } from './FeedbackThread';

vi.mock('../../api/comments', () => ({ listFeedback: vi.fn(), postFeedback: vi.fn() }));

const writer = makeUser('WRITER', { id: 'writer-1', name: 'Ada Writer' });

describe('FeedbackThread', () => {
  beforeEach(() => {
    vi.mocked(commentsApi.postFeedback).mockReset();
    vi.mocked(commentsApi.listFeedback)
      .mockReset()
      .mockResolvedValue([
        makeComment({
          id: 'f-2',
          body: 'Done, see the new intro.',
          author: { id: 'writer-1', name: 'Ada Writer', avatarUrl: null },
          createdAt: '2026-12-07T10:00:00Z',
        }),
        makeComment({
          id: 'f-1',
          body: 'Can you cite the survey?',
          author: { id: 'editor-1', name: 'Eve Editor', avatarUrl: null },
          createdAt: '2026-12-06T10:00:00Z',
        }),
      ]);
  });

  function renderThread() {
    return renderWithProviders(<FeedbackThread articleId="art-1" />, {
      auth: { user: writer, status: 'authenticated' },
    });
  }

  it('lists the notes oldest first, as a conversation', async () => {
    renderThread();
    const list = await screen.findByRole('list', { name: 'Notes with the editor' });
    const items = within(list).getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('Can you cite the survey?');
    expect(items[1]).toHaveTextContent('Done, see the new intro.');
  });

  it('posts a note and appends it', async () => {
    const user = userEvent.setup();
    vi.mocked(commentsApi.postFeedback).mockResolvedValue(
      makeComment({
        id: 'f-3',
        body: 'Thanks!',
        author: { id: 'writer-1', name: 'Ada Writer', avatarUrl: null },
        createdAt: '2026-12-08T10:00:00Z',
      }),
    );
    renderThread();
    await screen.findByText('Can you cite the survey?');
    await user.type(screen.getByRole('textbox', { name: 'Add a note' }), 'Thanks!');
    await user.click(screen.getByRole('button', { name: 'Post note' }));
    expect(commentsApi.postFeedback).toHaveBeenCalledWith('art-1', { body: 'Thanks!' });
    const items = within(screen.getByRole('list', { name: 'Notes with the editor' })).getAllByRole(
      'listitem',
    );
    expect(items).toHaveLength(3);
    expect(items[2]).toHaveTextContent('Thanks!');
    expect(screen.getByRole('textbox', { name: 'Add a note' })).toHaveValue('');
  });

  it('shows the error under the field when posting fails', async () => {
    const user = userEvent.setup();
    vi.mocked(commentsApi.postFeedback).mockRejectedValue(httpError(403, 'FORBIDDEN', ''));
    renderThread();
    await screen.findByText('Can you cite the survey?');
    await user.type(screen.getByRole('textbox', { name: 'Add a note' }), 'Hi');
    await user.click(screen.getByRole('button', { name: 'Post note' }));
    expect(await screen.findByText("You can't add notes to this story.")).toBeInTheDocument();
  });

  it('shows an empty state and no composer when posting is closed', async () => {
    vi.mocked(commentsApi.listFeedback).mockResolvedValue([]);
    renderWithProviders(<FeedbackThread articleId="art-1" canPost={false} />, {
      auth: { user: writer, status: 'authenticated' },
    });
    expect(await screen.findByText('No notes yet.')).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });
});
