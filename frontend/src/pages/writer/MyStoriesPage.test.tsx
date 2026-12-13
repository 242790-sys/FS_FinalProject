import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as articlesApi from '../../api/articles';
import { makeArticle, page } from '../../test/fixtures';
import { makeUser, renderWithProviders } from '../../test/utils';
import { MyStoriesPage } from './MyStoriesPage';
import { expectNoAxeViolations } from '../../test/axe';

vi.mock('../../api/articles', () => ({
  listMyArticles: vi.fn(),
  deleteArticle: vi.fn(),
}));

const auth = { user: makeUser('WRITER'), status: 'authenticated' as const };

describe('MyStoriesPage', () => {
  beforeEach(() => {
    vi.mocked(articlesApi.listMyArticles).mockResolvedValue(page([]));
  });

  it.each([
    ['/me/stories', ['DRAFT']],
    ['/me/stories?tab=review', ['UNDER_REVIEW', 'APPROVED']],
    ['/me/stories?tab=changes', ['CHANGES_REQUESTED']],
    ['/me/stories?tab=published', ['PUBLISHED']],
    ['/me/stories?tab=rejected', ['REJECTED']],
  ])('%s asks the API for %j', async (route, statuses) => {
    renderWithProviders(<MyStoriesPage />, { route, auth });
    await waitFor(() =>
      expect(articlesApi.listMyArticles).toHaveBeenCalledWith(
        expect.objectContaining({ status: statuses, page: 1 }),
      ),
    );
  });

  it('switches tabs and refetches with the new status', async () => {
    const user = userEvent.setup();
    renderWithProviders(<MyStoriesPage />, { route: '/me/stories', auth });
    expect(await screen.findByText('No drafts yet. Write your first story.')).toBeInTheDocument();
    const tabs = screen.getByRole('navigation', { name: 'Story status' });
    await user.click(within(tabs).getByRole('link', { name: 'Changes requested' }));
    await waitFor(() =>
      expect(articlesApi.listMyArticles).toHaveBeenLastCalledWith(
        expect.objectContaining({ status: ['CHANGES_REQUESTED'] }),
      ),
    );
    expect(within(tabs).getByRole('link', { name: 'Changes requested' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(await screen.findByText('No stories need changes right now.')).toBeInTheDocument();
    await expectNoAxeViolations(document.body);
  });

  it('shows status badges and actions by status, and deletes a draft after confirming', async () => {
    vi.mocked(articlesApi.listMyArticles).mockResolvedValue(
      page([
        makeArticle({ id: 'd1', title: 'My draft', status: 'DRAFT', slug: null }),
        makeArticle({ id: 'r1', title: 'Waiting', status: 'UNDER_REVIEW', slug: null }),
      ]),
    );
    vi.mocked(articlesApi.deleteArticle).mockResolvedValue();
    const user = userEvent.setup();
    renderWithProviders(<MyStoriesPage />, { route: '/me/stories', auth });

    expect(await screen.findByRole('link', { name: 'Edit My draft' })).toHaveAttribute(
      'href',
      '/write/d1',
    );
    expect(screen.getByRole('link', { name: 'View Waiting' })).toHaveAttribute('href', '/write/r1');
    const table = screen.getByRole('table');
    expect(within(table).getByText('In review')).toBeInTheDocument();
    expect(within(table).getByText('Draft')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete Waiting' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Delete My draft' }));
    const dialog = screen.getByRole('alertdialog', { name: 'Delete draft?' });
    await user.click(within(dialog).getByRole('button', { name: 'Delete draft' }));
    expect(articlesApi.deleteArticle).toHaveBeenCalledWith('d1');
    await waitFor(() => expect(articlesApi.listMyArticles).toHaveBeenCalledTimes(2));
  });

  it('offers View feedback for stories with changes requested or not accepted', async () => {
    vi.mocked(articlesApi.listMyArticles).mockResolvedValue(
      page([
        makeArticle({ id: 'c1', title: 'Needs work', status: 'CHANGES_REQUESTED', slug: null }),
        makeArticle({ id: 'x1', title: 'Turned down', status: 'REJECTED', slug: null }),
      ]),
    );
    renderWithProviders(<MyStoriesPage />, { route: '/me/stories?tab=changes', auth });

    expect(
      await screen.findByRole('link', { name: 'View feedback on Needs work' }),
    ).toHaveAttribute('href', '/write/c1#feedback');
    expect(screen.getByRole('link', { name: 'Edit Needs work' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View feedback on Turned down' })).toHaveAttribute(
      'href',
      '/write/x1#feedback',
    );
  });
});
