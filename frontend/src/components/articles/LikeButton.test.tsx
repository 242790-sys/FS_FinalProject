import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import * as articlesApi from '../../api/articles';
import { deferred, httpError } from '../../test/fixtures';
import { makeUser, renderWithProviders } from '../../test/utils';
import { LikeButton } from './LikeButton';

vi.mock('../../api/articles', () => ({ likeArticle: vi.fn(), unlikeArticle: vi.fn() }));

const reader = { user: makeUser('READER'), status: 'authenticated' as const };

describe('LikeButton', () => {
  beforeEach(() => {
    vi.mocked(articlesApi.likeArticle).mockReset();
    vi.mocked(articlesApi.unlikeArticle).mockReset();
  });

  it('likes straight away, before the server answers', async () => {
    const user = userEvent.setup();
    const req = deferred<void>();
    vi.mocked(articlesApi.likeArticle).mockReturnValue(req.promise);
    renderWithProviders(
      <LikeButton articleId="art-1" articlePath="/article/a" liked={false} count={4} />,
      { auth: reader },
    );
    const button = screen.getByRole('button', { name: 'Like, 4 likes' });
    expect(button).toHaveAttribute('aria-pressed', 'false');
    await user.click(button);
    expect(button).toHaveAttribute('aria-pressed', 'true');
    expect(button).toHaveAccessibleName('Liked, 5 likes');
    expect(articlesApi.likeArticle).toHaveBeenCalledWith('art-1');
    req.resolve();
  });

  it('rolls back and explains when the like fails', async () => {
    const user = userEvent.setup();
    vi.mocked(articlesApi.likeArticle).mockRejectedValue(httpError(500, 'X', ''));
    renderWithProviders(
      <LikeButton articleId="art-1" articlePath="/article/a" liked={false} count={4} />,
      { auth: reader },
    );
    await user.click(screen.getByRole('button', { name: 'Like, 4 likes' }));
    expect(await screen.findByText("Couldn't save your like. Try again.")).toBeInTheDocument();
    const button = screen.getByRole('button', { name: 'Like, 4 likes' });
    expect(button).toHaveAttribute('aria-pressed', 'false');
  });

  it('unlikes a liked story and rolls back on error', async () => {
    const user = userEvent.setup();
    vi.mocked(articlesApi.unlikeArticle).mockRejectedValue(httpError(500, 'X', ''));
    const onChange = vi.fn();
    renderWithProviders(
      <LikeButton articleId="art-1" articlePath="/article/a" liked count={1} onChange={onChange} />,
      { auth: reader },
    );
    await user.click(screen.getByRole('button', { name: 'Liked, 1 like' }));
    expect(onChange).toHaveBeenCalledWith({ liked: false, count: 0 });
    expect(await screen.findByText("Couldn't remove your like. Try again.")).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Liked, 1 like' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(onChange).toHaveBeenLastCalledWith({ liked: true, count: 1 });
  });

  it('asks logged-out visitors to log in and come back', async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <LikeButton articleId="art-1" articlePath="/article/a" liked={false} count={2} />,
    );
    await user.click(screen.getByRole('button', { name: 'Like, 2 likes' }));
    expect(articlesApi.likeArticle).not.toHaveBeenCalled();
    expect(screen.getByRole('link', { name: 'Log in to like this story' })).toHaveAttribute(
      'href',
      '/login?next=%2Farticle%2Fa',
    );
  });
});
