import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes, useLocation } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as analyticsApi from '../../api/analytics';
import type { WriterAnalytics } from '../../types';
import { makeUser, renderWithProviders } from '../../test/utils';
import WriterStatsPage from './WriterStatsPage';

vi.mock('../../api/analytics', () => ({ getWriterAnalytics: vi.fn() }));

function makeStats(overrides: Partial<WriterAnalytics> = {}): WriterAnalytics {
  return {
    range: '30d',
    totals: { views: 1120, comments: 9, likes: 30, published: 2 },
    previousTotals: { views: 1000, comments: 0, likes: 30, published: 1 },
    viewsPerDay: [
      { date: '2026-12-01', views: 500 },
      { date: '2026-12-02', views: 620 },
    ],
    articles: [
      {
        id: 'a1',
        title: 'Alpha story',
        slug: 'alpha',
        status: 'PUBLISHED',
        publishedAt: '2026-11-01T00:00:00Z',
        views: 100,
        comments: 7,
        likes: 3,
        totalViews: 400,
      },
      {
        id: 'a2',
        title: 'Beta story',
        slug: 'beta',
        status: 'PUBLISHED',
        publishedAt: '2026-11-02T00:00:00Z',
        views: 1020,
        comments: 2,
        likes: 27,
        totalViews: 1500,
      },
    ],
    mostPopular: { id: 'a2', title: 'Beta story', slug: 'beta', views: 1020 },
    ...overrides,
  };
}

function LocationProbe() {
  const location = useLocation();
  return <p data-testid="location">{location.pathname + location.search}</p>;
}

function renderPage(route = '/me/stats') {
  return renderWithProviders(
    <Routes>
      <Route
        path="/me/stats"
        element={
          <>
            <WriterStatsPage />
            <LocationProbe />
          </>
        }
      />
    </Routes>,
    { route, auth: { user: makeUser('WRITER'), status: 'authenticated' } },
  );
}

describe('WriterStatsPage', () => {
  beforeEach(() => {
    vi.mocked(analyticsApi.getWriterAnalytics).mockReset().mockResolvedValue(makeStats());
  });

  it('shows totals with the change in words, the chart, and the most popular story', async () => {
    renderPage();
    const views = (await screen.findByText('Views', { selector: 'dt' })).parentElement!;
    expect(views).toHaveTextContent('1,120');
    expect(views).toHaveTextContent('Up 12% vs previous 30 days');
    const comments = screen.getByText('Comments', { selector: 'dt' }).parentElement!;
    expect(comments).toHaveTextContent('Up from 0 in the previous 30 days');
    const likes = screen.getByText('Likes', { selector: 'dt' }).parentElement!;
    expect(likes).toHaveTextContent('No change vs previous 30 days');

    expect(screen.getByRole('img', { name: /Line chart of daily views/ })).toBeInTheDocument();
    expect(screen.getByText(/Most popular:/)).toHaveTextContent(
      'Most popular: Beta story · 1,020 views in the last 30 days',
    );
    expect(
      within(screen.getByText(/Most popular:/)).getByRole('link', { name: 'Beta story' }),
    ).toHaveAttribute('href', '/article/beta');
  });

  it('switching the range updates ?range= and refetches', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('Views', { selector: 'dt' });
    expect(analyticsApi.getWriterAnalytics).toHaveBeenLastCalledWith('30d', expect.anything());
    expect(screen.getByRole('radio', { name: '30 days' })).toBeChecked();

    await user.click(screen.getByRole('radio', { name: '7 days' }));
    expect(screen.getByTestId('location')).toHaveTextContent('/me/stats?range=7d');
    await waitFor(() =>
      expect(analyticsApi.getWriterAnalytics).toHaveBeenLastCalledWith('7d', expect.anything()),
    );
    expect(screen.getByRole('radio', { name: '7 days' })).toBeChecked();
    expect(await screen.findByText('Up 12% vs previous 7 days')).toBeInTheDocument();

    // Back to the default leaves the URL clean.
    await user.click(screen.getByRole('radio', { name: '30 days' }));
    expect(screen.getByTestId('location')).toHaveTextContent(/^\/me\/stats$/);
  });

  it('reads the range from the URL', async () => {
    renderPage('/me/stats?range=90d');
    await screen.findByText('Views', { selector: 'dt' });
    expect(analyticsApi.getWriterAnalytics).toHaveBeenCalledWith('90d', expect.anything());
    expect(screen.getByRole('radio', { name: '90 days' })).toBeChecked();
  });

  it('sorts the story table by views, comments and likes with aria-sort', async () => {
    const user = userEvent.setup();
    renderPage();
    const table = await screen.findByRole('table', { name: /Your stories/ });
    const titles = () =>
      within(table)
        .getAllByRole('rowheader')
        .map((c) => c.textContent);
    const header = (name: string) =>
      within(table).getByRole('button', { name }).closest('th') as HTMLElement;

    expect(titles()).toEqual(['Beta story', 'Alpha story']);
    expect(header('Views')).toHaveAttribute('aria-sort', 'descending');
    expect(header('Comments')).toHaveAttribute('aria-sort', 'none');

    await user.click(within(table).getByRole('button', { name: 'Comments' }));
    expect(titles()).toEqual(['Alpha story', 'Beta story']);
    expect(header('Comments')).toHaveAttribute('aria-sort', 'descending');
    expect(header('Views')).toHaveAttribute('aria-sort', 'none');

    await user.click(within(table).getByRole('button', { name: 'Comments' }));
    expect(titles()).toEqual(['Beta story', 'Alpha story']);
    expect(header('Comments')).toHaveAttribute('aria-sort', 'ascending');

    await user.click(within(table).getByRole('button', { name: 'Likes' }));
    expect(titles()).toEqual(['Beta story', 'Alpha story']);

    expect(within(table).getByRole('link', { name: 'Alpha story' })).toHaveAttribute(
      'href',
      '/article/alpha',
    );
  });

  it('shows an empty state for a writer with nothing published', async () => {
    vi.mocked(analyticsApi.getWriterAnalytics).mockResolvedValue(
      makeStats({
        totals: { views: 0, comments: 0, likes: 0, published: 0 },
        articles: [],
        viewsPerDay: [],
        mostPopular: null,
      }),
    );
    renderPage();
    expect(await screen.findByText(/You haven't published a story yet/)).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('shows the error with a retry that refetches', async () => {
    const user = userEvent.setup();
    vi.mocked(analyticsApi.getWriterAnalytics)
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValue(makeStats());
    renderPage();
    const retry = await screen.findByRole('button', { name: 'Try again' });
    expect(screen.getByText(/Couldn't load your stats/)).toBeInTheDocument();
    await user.click(retry);
    expect(await screen.findByText('Views', { selector: 'dt' })).toBeInTheDocument();
    expect(analyticsApi.getWriterAnalytics).toHaveBeenCalledTimes(2);
  });
});
