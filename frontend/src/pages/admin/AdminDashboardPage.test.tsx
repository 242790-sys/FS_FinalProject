import { screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import * as analyticsApi from '../../api/analytics';
import { makeUser, renderWithProviders } from '../../test/utils';
import AdminDashboardPage from './AdminDashboardPage';
import { expectNoAxeViolations } from '../../test/axe';

vi.mock('../../api/analytics', () => ({ getAdminAnalytics: vi.fn() }));

describe('AdminDashboardPage', () => {
  it('renders People, Content, Engagement and Top categories sections', async () => {
    vi.mocked(analyticsApi.getAdminAnalytics).mockResolvedValue({
      usersByRole: [
        { role: 'READER', count: 120 },
        { role: 'WRITER', count: 14 },
        { role: 'EDITOR', count: 3 },
        { role: 'ADMIN', count: 1 },
      ],
      registrationsPerWeek: [{ week: '2026-12-07', count: 9 }],
      articlesByStatus: [
        { status: 'PUBLISHED', count: 40 },
        { status: 'UNDER_REVIEW', count: 5 },
      ],
      publishedPerWeek: [{ week: '2026-12-07', count: 6 }],
      commentsPerWeek: [{ week: '2026-12-07', count: 31 }],
      viewsPerWeek: [{ week: '2026-12-07', count: 2400 }],
      topCategories: [{ slug: 'culture', name: 'Culture', published: 12, views: 5300 }],
      totals: { users: 138, publishedArticles: 40, comments: 410, views: 18000 },
    });
    renderWithProviders(<AdminDashboardPage />, {
      auth: { user: makeUser('ADMIN'), status: 'authenticated' },
    });

    const people = await screen.findByRole('region', { name: 'People' });
    expect(people).toHaveTextContent('Reader120');
    expect(people).toHaveTextContent('Writer14');
    expect(within(people).getByRole('img', { name: /registrations per week/ })).toBeInTheDocument();

    const content = screen.getByRole('region', { name: 'Content' });
    expect(content).toHaveTextContent('Published40');
    expect(content).toHaveTextContent('In review5');
    expect(within(content).getByRole('img', { name: /published per week/ })).toBeInTheDocument();

    const engagement = screen.getByRole('region', { name: 'Engagement' });
    expect(within(engagement).getAllByRole('img')).toHaveLength(2);
    expect(within(engagement).getAllByRole('table')[0]).toHaveTextContent('2,400');

    const top = screen.getByRole('region', { name: 'Top categories' });
    const row = within(within(top).getByRole('table')).getAllByRole('row')[1];
    expect(row).toHaveTextContent('Culture125,300');
    expect(within(row).getByRole('link', { name: 'Culture' })).toHaveAttribute(
      'href',
      '/category/culture',
    );

    expect(screen.getByText('Users', { selector: 'dt' }).parentElement).toHaveTextContent('138');
    await expectNoAxeViolations(document.body);
  });
});
