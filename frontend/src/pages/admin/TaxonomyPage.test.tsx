import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as categoriesApi from '../../api/categories';
import { httpError } from '../../test/fixtures';
import { makeUser, renderWithProviders } from '../../test/utils';
import TaxonomyPage from './TaxonomyPage';

vi.mock('../../api/categories', () => ({
  listCategories: vi.fn(),
  createCategory: vi.fn(),
  updateCategory: vi.fn(),
  deleteCategory: vi.fn(),
}));
vi.mock('../../api/tags', () => ({
  listPopularTags: vi.fn().mockResolvedValue([{ id: 't1', name: 'ai', slug: 'ai', count: 4 }]),
  searchTags: vi.fn().mockResolvedValue([]),
  renameTag: vi.fn(),
  deleteTag: vi.fn(),
}));

const auth = { user: makeUser('ADMIN'), status: 'authenticated' as const };

describe('TaxonomyPage', () => {
  beforeEach(() => {
    vi.mocked(categoriesApi.listCategories).mockResolvedValue([
      {
        id: 'c1',
        name: 'Technology',
        slug: 'technology',
        description: null,
        aiLabel: 'tech',
        articleCount: 3,
      },
    ]);
  });

  it('shows a 409 CATEGORY_IN_USE inline in the delete dialog and keeps the row', async () => {
    vi.mocked(categoriesApi.deleteCategory).mockRejectedValue(
      httpError(409, 'CATEGORY_IN_USE', '"Technology" is used by 3 articles and 1 community.'),
    );
    const user = userEvent.setup();
    renderWithProviders(<TaxonomyPage />, { auth });

    await user.click(await screen.findByRole('button', { name: 'Delete Technology' }));
    const dialog = screen.getByRole('alertdialog', { name: 'Delete category?' });
    await user.click(within(dialog).getByRole('button', { name: 'Delete category' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      /used by 3 articles and 1 community/,
    );
    expect(categoriesApi.deleteCategory).toHaveBeenCalledWith('c1');
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    const categories = screen.getByRole('table', { name: 'Categories' });
    expect(within(categories).getByText('Technology')).toBeInTheDocument();
  });

  it('creates a category with an AI label', async () => {
    vi.mocked(categoriesApi.createCategory).mockResolvedValue({
      id: 'c2',
      name: 'Health',
      slug: 'health',
      description: null,
      aiLabel: 'health',
      articleCount: 0,
    });
    const user = userEvent.setup();
    renderWithProviders(<TaxonomyPage />, { auth });
    await screen.findByText('Technology');
    await user.click(screen.getByRole('button', { name: 'Add category' }));
    await user.type(screen.getByLabelText('Name'), 'Health');
    await user.type(screen.getByLabelText('AI label'), 'health');
    await user.click(screen.getByRole('button', { name: 'Add category' }));
    expect(categoriesApi.createCategory).toHaveBeenCalledWith({
      name: 'Health',
      description: null,
      aiLabel: 'health',
    });
    expect(await screen.findByText('Health')).toBeInTheDocument();
  });

  it('lists tags with usage counts', async () => {
    renderWithProviders(<TaxonomyPage />, { auth });
    const tags = await screen.findByRole('table', { name: 'Tags' });
    expect(within(tags).getByText('ai')).toBeInTheDocument();
    expect(within(tags).getByText('4 articles')).toBeInTheDocument();
  });
});
