import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as bookmarksApi from '../../api/bookmarks';
import { deferred, httpError } from '../../test/fixtures';
import { makeUser, renderWithProviders } from '../../test/utils';
import { SaveButton } from './SaveButton';

vi.mock('../../api/bookmarks', () => ({ saveArticle: vi.fn(), unsaveArticle: vi.fn() }));

const reader = { user: makeUser('READER'), status: 'authenticated' as const };

describe('SaveButton', () => {
  beforeEach(() => {
    vi.mocked(bookmarksApi.saveArticle).mockReset();
    vi.mocked(bookmarksApi.unsaveArticle).mockReset();
  });

  it('saves straight away and ignores a second click while waiting', async () => {
    const user = userEvent.setup();
    const req = deferred<void>();
    vi.mocked(bookmarksApi.saveArticle).mockReturnValue(req.promise);
    renderWithProviders(<SaveButton articleId="art-1" articlePath="/article/a" saved={false} />, {
      auth: reader,
    });
    const button = screen.getByRole('button', { name: 'Save' });
    expect(button).toHaveAttribute('aria-pressed', 'false');
    await user.click(button);
    expect(button).toHaveAttribute('aria-pressed', 'true');
    expect(button).toHaveAccessibleName('Saved');
    await user.click(button);
    expect(bookmarksApi.saveArticle).toHaveBeenCalledExactlyOnceWith('art-1');
    expect(bookmarksApi.unsaveArticle).not.toHaveBeenCalled();
    req.resolve();
  });

  it('rolls back and explains when saving fails', async () => {
    const user = userEvent.setup();
    vi.mocked(bookmarksApi.saveArticle).mockRejectedValue(httpError(500, 'X', ''));
    renderWithProviders(<SaveButton articleId="art-1" articlePath="/article/a" saved={false} />, {
      auth: reader,
    });
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText("Couldn't save this story. Try again.")).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('removes a saved story, names it in lists, and rolls back on error', async () => {
    const user = userEvent.setup();
    vi.mocked(bookmarksApi.unsaveArticle).mockRejectedValue(httpError(500, 'X', ''));
    renderWithProviders(
      <SaveButton articleId="art-1" articlePath="/article/a" saved title="Slow reading" />,
      { auth: reader },
    );
    await user.click(screen.getByRole('button', { name: 'Saved: Slow reading' }));
    expect(bookmarksApi.unsaveArticle).toHaveBeenCalledWith('art-1');
    expect(
      await screen.findByText("Couldn't remove this story from your Library. Try again."),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Saved: Slow reading' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('asks logged-out visitors to log in and come back', async () => {
    const user = userEvent.setup();
    renderWithProviders(<SaveButton articleId="art-1" articlePath="/article/a" saved={false} />);
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(bookmarksApi.saveArticle).not.toHaveBeenCalled();
    expect(screen.getByRole('link', { name: 'Log in to save this story' })).toHaveAttribute(
      'href',
      '/login?next=%2Farticle%2Fa',
    );
  });
});
