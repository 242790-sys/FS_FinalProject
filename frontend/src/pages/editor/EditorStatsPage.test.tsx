import { screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as analyticsApi from '../../api/analytics';
import type { EditorAnalytics } from '../../types';
import { makeUser, renderWithProviders } from '../../test/utils';
import EditorStatsPage from './EditorStatsPage';

vi.mock('../../api/analytics', () => ({ getEditorAnalytics: vi.fn() }));

function makeStats(overrides: Partial<EditorAnalytics> = {}): EditorAnalytics {
  return {
    pendingReviews: 4,
    awaitingPublish: 2,
    avgTimeInReviewHours: 36,
    decisionsPerWeek: [
      { week: '2026-11-30', approved: 3, changesRequested: 1, rejected: 0 },
      { week: '2026-12-07', approved: 2, changesRequested: 2, rejected: 1 },
    ],
    myDecisions: 6,
    recentActivity: [
      {
        at: new Date(Date.now() - 5 * 60_000).toISOString(),
        actor: { id: 'e1', name: 'Eve Editor' },
        action: 'ARTICLE_APPROVED',
        article: { id: 'art-9', title: 'Night trains' },
      },
    ],
    ...overrides,
  };
}

const auth = { user: makeUser('EDITOR'), status: 'authenticated' as const };

describe('EditorStatsPage', () => {
  beforeEach(() => {
    vi.mocked(analyticsApi.getEditorAnalytics).mockReset().mockResolvedValue(makeStats());
  });

  it('shows the desk figures with a humanised average time in review', async () => {
    renderWithProviders(<EditorStatsPage />, { auth });
    const figure = async (label: string) =>
      (await screen.findByText(label, { selector: 'dt' })).parentElement as HTMLElement;
    expect(await figure('Pending reviews')).toHaveTextContent('4');
    expect(await figure('Awaiting publish')).toHaveTextContent('2');
    expect(await figure('Average time in review')).toHaveTextContent('1.5 days');
    expect(await figure('Your decisions')).toHaveTextContent('6');
    expect(screen.getByRole('link', { name: 'Open review queue' })).toHaveAttribute(
      'href',
      '/editor/queue',
    );
  });

  it('shows "—" when no review has finished', async () => {
    vi.mocked(analyticsApi.getEditorAnalytics).mockResolvedValue(
      makeStats({ avgTimeInReviewHours: null }),
    );
    renderWithProviders(<EditorStatsPage />, { auth });
    const avg = (await screen.findByText('Average time in review', { selector: 'dt' }))
      .parentElement as HTMLElement;
    expect(avg).toHaveTextContent('—');
    expect(avg).toHaveTextContent('No reviews finished in the last 30 days');
  });

  it('charts decisions per week with a text legend and table, and lists recent activity', async () => {
    renderWithProviders(<EditorStatsPage />, { auth });
    expect(
      await screen.findByRole('img', { name: /Stacked bar chart of review decisions/ }),
    ).toBeInTheDocument();
    const decisions = screen.getByRole('region', { name: 'Decisions per week' });
    expect(decisions).toHaveTextContent('ApprovedChanges requestedNot accepted');
    const rows = within(within(decisions).getByRole('table')).getAllByRole('row');
    expect(rows[2]).toHaveTextContent('Week of Dec 7221');

    const activity = screen.getByRole('region', { name: 'Recent activity' });
    const item = within(activity).getByRole('listitem');
    expect(item).toHaveTextContent('Eve Editor approved Night trains');
    expect(item).toHaveTextContent('5 min ago');
    expect(within(item).getByRole('link', { name: 'Night trains' })).toHaveAttribute(
      'href',
      '/editor/review/art-9',
    );
  });
});
