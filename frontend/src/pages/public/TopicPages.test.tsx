import { screen } from '@testing-library/react';
import { Route, Routes } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as articlesApi from '../../api/articles';
import * as categoriesApi from '../../api/categories';
import * as tagsApi from '../../api/tags';
import { page } from '../../test/fixtures';
import { renderWithProviders } from '../../test/utils';
import { CategoryPage, TagPage } from './TopicPages';

vi.mock('../../api/articles', () => ({ listArticles: vi.fn() }));
vi.mock('../../api/categories', () => ({ listCategories: vi.fn() }));
vi.mock('../../api/tags', () => ({ searchTags: vi.fn(), listPopularTags: vi.fn() }));

function renderAt(route: string) {
  return renderWithProviders(
    <Routes>
      <Route path="/category/:slug" element={<CategoryPage />} />
      <Route path="/tag/:slug" element={<TagPage />} />
    </Routes>,
    { route },
  );
}

describe('topic pages', () => {
  beforeEach(() => {
    vi.mocked(articlesApi.listArticles).mockReset().mockResolvedValue(page([]));
    vi.mocked(categoriesApi.listCategories)
      .mockReset()
      .mockResolvedValue([
        {
          id: 'c1',
          name: 'Technology',
          slug: 'tech',
          description: null,
          aiLabel: null,
          articleCount: 3,
        },
      ]);
    vi.mocked(tagsApi.searchTags)
      .mockReset()
      .mockResolvedValue([{ id: 't1', name: 'Machine learning', slug: 'ml' }]);
    vi.mocked(tagsApi.listPopularTags).mockReset().mockResolvedValue([]);
  });

  it('links a category to search with the filter preset', async () => {
    renderAt('/category/tech');
    const link = await screen.findByRole('link', { name: 'Search within Technology' });
    expect(link).toHaveAttribute('href', '/search?category=tech');
  });

  it('links a tag to search with the filter preset', async () => {
    renderAt('/tag/ml');
    const link = await screen.findByRole('link', { name: 'Search within Machine learning' });
    expect(link).toHaveAttribute('href', '/search?tags=ml');
  });
});
