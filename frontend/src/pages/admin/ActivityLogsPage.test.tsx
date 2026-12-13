import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as adminApi from '../../api/admin';
import { expectNoAxeViolations } from '../../test/axe';
import { httpError, page } from '../../test/fixtures';
import { makeUser, renderWithProviders } from '../../test/utils';
import type { ActivityLog } from '../../types';
import ActivityLogsPage from './ActivityLogsPage';

vi.mock('../../api/admin', () => ({
  listActivityLogs: vi.fn(),
  listActivityActions: vi.fn(),
  listUsers: vi.fn(),
}));

const auth = { user: makeUser('ADMIN'), status: 'authenticated' as const };

const submitted: ActivityLog = {
  id: 2,
  actor: { id: 'w1', name: 'Wren Hayes', email: 'writer1@sonder.test', role: 'WRITER' },
  action: 'ARTICLE_SUBMITTED',
  entityType: 'ARTICLE',
  entityId: 'art-1',
  metadata: { title: 'AI in Healthcare', from: 'DRAFT', to: 'IN_REVIEW', fields: ['body'] },
  createdAt: new Date(Date.now() - 5 * 60_000).toISOString(),
};
const roleChange: ActivityLog = {
  id: 1,
  actor: { id: 'ad1', name: 'Amara Okafor', role: 'ADMIN' },
  action: 'USER_ROLE_CHANGED',
  entityType: 'USER',
  entityId: 'r1',
  entityTitle: 'Rae Reader',
  ip: '203.0.113.5',
  meta: { from: 'READER', to: 'WRITER' },
  at: '2026-12-01T09:00:00Z',
};

describe('ActivityLogsPage', () => {
  beforeEach(() => {
    vi.mocked(adminApi.listActivityLogs).mockResolvedValue(page([submitted, roleChange]));
    vi.mocked(adminApi.listActivityActions).mockResolvedValue([
      'ARTICLE_SUBMITTED',
      'USER_ROLE_CHANGED',
      'USER_LOGIN',
    ]);
  });

  it('shows readable rows with links, roles, change summaries and IPs', async () => {
    const { container } = renderWithProviders(<ActivityLogsPage />, {
      route: '/admin/activity',
      auth,
    });
    const table = await screen.findByRole('table', { name: 'Activity log' });
    const rows = within(table).getAllByRole('row');
    expect(rows[1]).toHaveTextContent('Wren Hayes');
    expect(rows[1]).toHaveTextContent('Writer');
    expect(rows[1]).toHaveTextContent('submitted a story for review');
    expect(rows[1]).toHaveTextContent('Draft → In review');
    expect(rows[1]).toHaveTextContent('5 min ago');
    expect(within(rows[1]).getByRole('link', { name: 'AI in Healthcare' })).toHaveAttribute(
      'href',
      '/editor/review/art-1',
    );
    expect(rows[2]).toHaveTextContent('Reader → Writer');
    expect(rows[2]).toHaveTextContent('IP 203.0.11');
    expect(within(rows[2]).getByRole('link', { name: 'Rae Reader' })).toHaveAttribute(
      'href',
      '/admin/users?q=Rae%20Reader',
    );
    // Absolute time on hover.
    expect(within(rows[1]).getByText('5 min ago')).toHaveAttribute('title');
    await expectNoAxeViolations(container);
  });

  it('expands a row into a key/value list instead of raw JSON', async () => {
    const user = userEvent.setup();
    renderWithProviders(<ActivityLogsPage />, { route: '/admin/activity', auth });
    const toggle = await screen.findByRole('button', {
      name: /Show details: Wren Hayes submitted/,
    });
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const terms = screen.getAllByRole('term').map((t) => t.textContent);
    expect(terms).toEqual(
      expect.arrayContaining(['From', 'To', 'Title', 'Changed fields', 'Actor email']),
    );
    expect(screen.getByText('body')).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('{"');
  });

  it('reads filters from the URL and sends several actions at once', async () => {
    renderWithProviders(<ActivityLogsPage />, {
      route:
        '/admin/activity?action=ARTICLE_SUBMITTED,USER_LOGIN&entityType=ARTICLE&from=2026-12-01&page=2',
      auth,
    });
    await screen.findByRole('table');
    expect(adminApi.listActivityLogs).toHaveBeenLastCalledWith(
      expect.objectContaining({
        action: 'ARTICLE_SUBMITTED,USER_LOGIN',
        entityType: 'ARTICLE',
        page: 2,
        from: expect.any(String),
      }),
      expect.anything(),
    );
    expect(screen.getByRole('button', { name: /Action 2 actions/ })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Entity' })).toHaveValue('ARTICLE');
  });

  it('opens the action menu, filters, and closes on Escape', async () => {
    const user = userEvent.setup();
    renderWithProviders(<ActivityLogsPage />, { route: '/admin/activity', auth });
    await screen.findByRole('table');
    const button = screen.getByRole('button', { name: /Action All actions/ });
    await user.click(button);
    await user.click(screen.getByRole('checkbox', { name: 'Logged in' }));
    expect(adminApi.listActivityLogs).toHaveBeenLastCalledWith(
      expect.objectContaining({ action: 'USER_LOGIN', page: 1 }),
      expect.anything(),
    );
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('group', { name: 'Choose actions' })).not.toBeInTheDocument();
    expect(button).toHaveFocus();
  });

  it('has empty and error states', async () => {
    vi.mocked(adminApi.listActivityLogs).mockResolvedValueOnce(page([]));
    const { unmount } = renderWithProviders(<ActivityLogsPage />, {
      route: '/admin/activity?entityType=TAG',
      auth,
    });
    expect(await screen.findByText('No activity matches these filters.')).toBeInTheDocument();
    unmount();

    vi.mocked(adminApi.listActivityLogs).mockRejectedValueOnce(httpError(500));
    const user = userEvent.setup();
    renderWithProviders(<ActivityLogsPage />, { route: '/admin/activity', auth });
    expect(await screen.findByRole('alert')).toHaveTextContent('Request failed');
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('table')).toBeInTheDocument();
  });
});
