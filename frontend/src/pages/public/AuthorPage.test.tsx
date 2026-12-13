import { screen } from '@testing-library/react';
import { Route, Routes } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as articlesApi from '../../api/articles';
import * as usersApi from '../../api/users';
import { httpError, makeArticle, page } from '../../test/fixtures';
import { renderWithProviders } from '../../test/utils';
import { AuthorPage } from './AuthorPage';

vi.mock('../../api/users', () => ({ getUserProfile: vi.fn() }));
vi.mock('../../api/articles', () => ({ listArticles: vi.fn() }));

function renderPage(id = 'writer-1') {
  return renderWithProviders(
    <Routes>
      <Route path="/author/:id" element={<AuthorPage />} />
    </Routes>,
    { route: `/author/${id}` },
  );
}

describe('AuthorPage', () => {
  beforeEach(() => {
    vi.mocked(usersApi.getUserProfile).mockReset().mockResolvedValue({
      id: 'writer-1',
      name: 'Ada Writer',
      bio: 'Writes about slow reading.',
      avatarUrl: null,
      role: 'WRITER',
      publishedCount: 12,
      joinedAt: '2026-03-15T10:00:00Z',
    });
    vi.mocked(articlesApi.listArticles)
      .mockReset()
      .mockResolvedValue(page([makeArticle({ title: 'Learning to read slowly' })], 1, 2));
  });

  it('shows the profile header and the published stories', async () => {
    renderPage();
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Ada Writer' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Writes about slow reading.')).toBeInTheDocument();
    expect(screen.getByText('12 stories · Joined March 2026')).toBeInTheDocument();
    expect(
      await screen.findByRole('link', { name: 'Learning to read slowly' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Load more' })).toBeInTheDocument();
    expect(articlesApi.listArticles).toHaveBeenCalledWith({
      author: 'writer-1',
      sort: 'newest',
      page: 1,
      limit: 10,
    });
    expect(screen.getByRole('link', { name: 'Search their stories' })).toHaveAttribute(
      'href',
      '/search?author=writer-1',
    );
    expect(usersApi.getUserProfile).toHaveBeenCalledWith('writer-1', expect.any(AbortSignal));
  });

  it('shows a not-found state on 404', async () => {
    vi.mocked(usersApi.getUserProfile).mockRejectedValue(
      httpError(404, 'NOT_FOUND', 'User not found'),
    );
    renderPage('missing');
    expect(await screen.findByRole('heading', { name: 'Author not found' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to Home' })).toBeInTheDocument();
    expect(articlesApi.listArticles).not.toHaveBeenCalled();
  });

  it('offers a retry for other errors', async () => {
    vi.mocked(usersApi.getUserProfile).mockRejectedValueOnce(httpError(500, 'X', ''));
    renderPage();
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't load this profile");
    screen.getByRole('button', { name: 'Try again' }).click();
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Ada Writer' }),
    ).toBeInTheDocument();
  });
});
