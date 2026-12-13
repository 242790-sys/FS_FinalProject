import { screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as reviewsApi from '../../api/reviews';
import { makeArticle, page } from '../../test/fixtures';
import { makeUser, renderWithProviders } from '../../test/utils';
import type { ReviewQueueItem } from '../../types';
import { ReviewQueuePage } from './ReviewQueuePage';
import { expectNoAxeViolations } from '../../test/axe';

vi.mock('../../api/reviews', () => ({ getReviewQueue: vi.fn() }));

const auth = { user: makeUser('EDITOR'), status: 'authenticated' as const };
const NOW = new Date('2026-12-13T12:00:00Z');

function item(o: Partial<ReviewQueueItem>): ReviewQueueItem {
  return {
    ...makeArticle({ status: 'UNDER_REVIEW', slug: null, publishedAt: null }),
    reviewingBy: null,
    ...o,
  };
}

describe('ReviewQueuePage', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
  });
  afterEach(() => vi.useRealTimers());

  it('lists stories oldest first with author, category, times and who is reviewing', async () => {
    vi.mocked(reviewsApi.getReviewQueue).mockResolvedValue({
      ...page([
        item({
          id: 'new',
          title: 'Fresh piece',
          submittedAt: '2026-12-13T09:00:00Z',
          author: { id: 'w2', name: 'Bo Writer', avatarUrl: null },
        }),
        item({
          id: 'old',
          title: 'Old piece',
          submittedAt: '2026-12-10T12:00:00Z',
          category: { id: 'c2', name: 'Science', slug: 'science' },
          reviewingBy: { id: 'editor-2', name: 'Sam Editor' },
        }),
      ]),
      meta: { page: 1, limit: 20, total: 2, totalPages: 1 },
    });
    renderWithProviders(<ReviewQueuePage />, { route: '/editor/queue', auth });

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Review queue (2)' }),
    ).toBeVisible();
    const rows = within(screen.getByRole('table')).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(2);

    // Oldest submission first.
    expect(within(rows[0]).getByRole('link', { name: 'Old piece' })).toHaveAttribute(
      'href',
      '/editor/review/old',
    );
    expect(rows[0]).toHaveTextContent('Being reviewed by Sam Editor');
    expect(rows[0]).toHaveTextContent('Ada Writer');
    expect(rows[0]).toHaveTextContent('Science');
    expect(rows[0]).toHaveTextContent('3 days');

    expect(within(rows[1]).getByRole('link', { name: 'Fresh piece' })).toBeInTheDocument();
    expect(rows[1]).not.toHaveTextContent('Being reviewed by');
    expect(rows[1]).toHaveTextContent('Bo Writer');
    expect(rows[1]).toHaveTextContent('3 h ago');
    expect(rows[1]).toHaveTextContent('3 hours');
    await expectNoAxeViolations(document.body);
  });

  it('shows the empty state', async () => {
    vi.mocked(reviewsApi.getReviewQueue).mockResolvedValue({
      data: [],
      meta: { page: 1, limit: 20, total: 0, totalPages: 0 },
    });
    renderWithProviders(<ReviewQueuePage />, { route: '/editor/queue', auth });
    expect(await screen.findByText('Nothing waiting for review.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Review queue (0)');
  });
});
