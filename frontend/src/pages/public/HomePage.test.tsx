import { screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as articlesApi from '../../api/articles';
import * as categoriesApi from '../../api/categories';
import * as tagsApi from '../../api/tags';
import { expectNoAxeViolations } from '../../test/axe';
import { makeArticle, page } from '../../test/fixtures';
import { renderWithProviders } from '../../test/utils';
import { HomePage } from './HomePage';

vi.mock('../../api/articles', () => ({ listArticles: vi.fn() }));
vi.mock('../../api/categories', () => ({ listCategories: vi.fn() }));
vi.mock('../../api/tags', () => ({ searchTags: vi.fn(), listPopularTags: vi.fn() }));

describe('HomePage', () => {
  beforeEach(() => {
    vi.mocked(articlesApi.listArticles)
      .mockReset()
      .mockResolvedValue(page([makeArticle({ title: 'Learning to read slowly' })]));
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
    vi.mocked(tagsApi.listPopularTags).mockReset().mockResolvedValue([]);
  });

  it('shows the feed tabs and stories, with no axe violations', async () => {
    renderWithProviders(<HomePage />, { route: '/' });
    expect(await screen.findByRole('link', { name: 'Technology' })).toBeInTheDocument();
    expect(await screen.findByText('Learning to read slowly')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Latest' })).toHaveAttribute('aria-current', 'page');
    await expectNoAxeViolations(document.body);
  });
});
