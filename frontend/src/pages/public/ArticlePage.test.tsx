import { screen, waitFor, within } from '@testing-library/react';
import { StrictMode } from 'react';
import { Route, Routes } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as aiApi from '../../api/ai';
import * as analyticsApi from '../../api/analytics';
import * as articlesApi from '../../api/articles';
import * as commentsApi from '../../api/comments';
import type { AuthValue } from '../../context/auth';
import { makeArticle, page } from '../../test/fixtures';
import { makeUser, renderWithProviders } from '../../test/utils';
import { ArticlePage } from './ArticlePage';
import { expectNoAxeViolations } from '../../test/axe';

vi.mock('../../api/articles', () => ({
  getArticleBySlug: vi.fn(),
  likeArticle: vi.fn(),
  unlikeArticle: vi.fn(),
}));
vi.mock('../../api/bookmarks', () => ({ saveArticle: vi.fn(), unsaveArticle: vi.fn() }));
vi.mock('../../api/comments', () => ({ listComments: vi.fn() }));
vi.mock('../../api/ai', () => ({ getRelatedArticles: vi.fn() }));
vi.mock('../../api/analytics', () => ({ recordArticleView: vi.fn(() => Promise.resolve()) }));

function renderArticle(auth?: Partial<AuthValue>, withRail = false) {
  return renderWithProviders(
    <Routes>
      <Route path="/article/:slug" element={<ArticlePage />} />
    </Routes>,
    { route: '/article/learning-to-read-slowly', auth, withRail },
  );
}

describe('ArticlePage engagement', () => {
  beforeEach(() => {
    vi.mocked(commentsApi.listComments).mockResolvedValue(page([]));
    vi.mocked(aiApi.getRelatedArticles).mockResolvedValue({ items: [], source: 'fallback' });
  });

  it('shows the like state from likedByMe and the comments section', async () => {
    vi.mocked(articlesApi.getArticleBySlug).mockResolvedValue(
      makeArticle({ likedByMe: true, likeCount: 7, commentCount: 0 }),
    );
    renderArticle({ user: makeUser('READER'), status: 'authenticated' });
    const like = await screen.findByRole('button', { name: 'Liked, 7 likes' });
    expect(like).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('heading', { name: 'Comments' })).toBeInTheDocument();
    expect(await screen.findByText('No comments yet. Start the conversation.')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Add a comment' })).toBeInTheDocument();
    await expectNoAxeViolations(document.body);
  });

  it('shows the saved state from savedByMe', async () => {
    vi.mocked(articlesApi.getArticleBySlug).mockResolvedValue(makeArticle({ savedByMe: true }));
    renderArticle({ user: makeUser('READER'), status: 'authenticated' });
    expect(await screen.findByRole('button', { name: 'Saved' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('tracks reading progress on the story body only', async () => {
    vi.mocked(articlesApi.getArticleBySlug).mockResolvedValue(makeArticle());
    const observe = vi.spyOn(ResizeObserver.prototype, 'observe');
    const { container } = renderArticle();
    await screen.findByRole('heading', { name: /^Comments/ });
    expect(container.querySelector('.reading-progress')).toBeInTheDocument();
    expect(observe).toHaveBeenCalledWith(container.querySelector('.article-body'));
    expect(container.querySelector('.article-body')).not.toHaveTextContent('Comments');
  });

  it('waits for the session check before loading the story', async () => {
    vi.mocked(articlesApi.getArticleBySlug).mockReset().mockResolvedValue(makeArticle());
    renderArticle({ status: 'loading' });
    await Promise.resolve();
    expect(articlesApi.getArticleBySlug).not.toHaveBeenCalled();
  });

  it('invites logged-out readers to log in to comment', async () => {
    vi.mocked(articlesApi.getArticleBySlug).mockResolvedValue(makeArticle());
    renderArticle();
    expect(
      await screen.findByRole('link', { name: 'Log in to join the conversation' }),
    ).toHaveAttribute('href', '/login?next=%2Farticle%2Flearning-to-read-slowly');
    expect(screen.queryByRole('textbox', { name: 'Add a comment' })).not.toBeInTheDocument();
  });
});

describe('ArticlePage related stories', () => {
  beforeEach(() => {
    vi.mocked(commentsApi.listComments).mockResolvedValue(page([]));
    vi.mocked(articlesApi.getArticleBySlug).mockResolvedValue(makeArticle());
  });

  it('lists related stories with author and reading time in the right rail', async () => {
    vi.mocked(aiApi.getRelatedArticles).mockResolvedValue({
      source: 'ai',
      items: [
        makeArticle({
          id: 'art-2',
          title: 'Reading on trains',
          slug: 'reading-on-trains',
          readingMinutes: 6,
          author: { id: 'w-2', name: 'Bo Writer', avatarUrl: null },
        }),
      ],
    });
    renderArticle(undefined, true);
    const rail = screen.getByRole('complementary', { name: 'Context' });
    const section = await within(rail).findByRole('region', { name: 'Related stories' });
    expect(aiApi.getRelatedArticles).toHaveBeenCalledWith('art-1');
    expect(within(section).getByRole('link', { name: 'Reading on trains' })).toHaveAttribute(
      'href',
      '/article/reading-on-trains',
    );
    expect(section).toHaveTextContent('Bo Writer · 6 min read');
    // Readers don't need AI branding.
    expect(section).not.toHaveTextContent(/AI/);
  });

  it('hides the section when there are no related stories', async () => {
    vi.mocked(aiApi.getRelatedArticles).mockResolvedValue({ items: [], source: 'fallback' });
    renderArticle(undefined, true);
    await screen.findByRole('heading', { level: 1, name: 'Learning to read slowly' });
    await waitFor(() => expect(aiApi.getRelatedArticles).toHaveBeenCalled());
    expect(screen.queryByRole('heading', { name: 'Related stories' })).not.toBeInTheDocument();
  });
});

describe('ArticlePage view count', () => {
  beforeEach(() => {
    vi.mocked(commentsApi.listComments).mockResolvedValue(page([]));
    vi.mocked(aiApi.getRelatedArticles).mockResolvedValue({ items: [], source: 'fallback' });
    vi.mocked(analyticsApi.recordArticleView).mockReset().mockResolvedValue(undefined);
  });

  function renderStrict(auth?: Partial<AuthValue>) {
    return renderWithProviders(
      <StrictMode>
        <Routes>
          <Route path="/article/:slug" element={<ArticlePage />} />
        </Routes>
      </StrictMode>,
      { route: '/article/learning-to-read-slowly', auth },
    );
  }

  it('records one view per visit, even with StrictMode effects running twice', async () => {
    vi.mocked(articlesApi.getArticleBySlug).mockResolvedValue(makeArticle());
    renderStrict({ user: makeUser('READER'), status: 'authenticated' });
    await screen.findByRole('heading', { name: 'Learning to read slowly', level: 1 });
    await waitFor(() => expect(analyticsApi.recordArticleView).toHaveBeenCalledWith('art-1'));
    expect(analyticsApi.recordArticleView).toHaveBeenCalledTimes(1);
  });

  it('counts logged-out readers and ignores a failed request', async () => {
    vi.mocked(articlesApi.getArticleBySlug).mockResolvedValue(makeArticle());
    vi.mocked(analyticsApi.recordArticleView).mockRejectedValue(new Error('offline'));
    renderStrict();
    await screen.findByRole('heading', { name: 'Learning to read slowly', level: 1 });
    await waitFor(() => expect(analyticsApi.recordArticleView).toHaveBeenCalledTimes(1));
    expect(
      screen.getByRole('heading', { name: 'Learning to read slowly', level: 1 }),
    ).toBeVisible();
  });

  it('does not count the author reading their own story', async () => {
    vi.mocked(articlesApi.getArticleBySlug).mockResolvedValue(makeArticle());
    renderStrict({ user: makeUser('WRITER', { id: 'writer-1' }), status: 'authenticated' });
    await screen.findByRole('heading', { name: 'Learning to read slowly', level: 1 });
    await new Promise((r) => setTimeout(r, 20));
    expect(analyticsApi.recordArticleView).not.toHaveBeenCalled();
  });

  it('does not count a story that is not published', async () => {
    vi.mocked(articlesApi.getArticleBySlug).mockResolvedValue(
      makeArticle({ status: 'DRAFT', publishedAt: null }),
    );
    renderStrict({ user: makeUser('EDITOR'), status: 'authenticated' });
    await screen.findByRole('heading', { name: 'Learning to read slowly', level: 1 });
    await new Promise((r) => setTimeout(r, 20));
    expect(analyticsApi.recordArticleView).not.toHaveBeenCalled();
  });
});
