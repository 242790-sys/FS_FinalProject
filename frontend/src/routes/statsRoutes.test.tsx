import { screen } from '@testing-library/react';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import * as analyticsApi from '../api/analytics';
import type { Role } from '../types';
import { makeUser, renderWithProviders } from '../test/utils';
import { AppRoutes } from './AppRoutes';
import { ROLE_LANDING } from './landing';
import { navGroupsFor } from './navigation';

vi.mock('../api/analytics', () => ({
  getWriterAnalytics: vi.fn(() => new Promise(() => {})),
  getEditorAnalytics: vi.fn(() => new Promise(() => {})),
  getAdminAnalytics: vi.fn(() => new Promise(() => {})),
  recordArticleView: vi.fn(),
}));

function visit(route: string, role: Role) {
  return renderWithProviders(<AppRoutes />, {
    route,
    auth: { user: makeUser(role), status: 'authenticated' },
  });
}

const forbidden = () =>
  screen.findByRole('heading', { name: /you don't have access to this page/i });

describe('analytics routes are guarded by role', () => {
  // Warm the lazy page chunks so the first route doesn't race the import on a busy machine.
  beforeAll(async () => {
    await Promise.all([
      import('../pages/writer/WriterStatsPage'),
      import('../pages/editor/EditorStatsPage'),
      import('../pages/admin/AdminDashboardPage'),
    ]);
  }, 60_000);

  it.each([
    ['/me/stats', 'READER'],
    ['/me/stats', 'EDITOR'],
    ['/editor/stats', 'READER'],
    ['/editor/stats', 'WRITER'],
    ['/admin', 'WRITER'],
    ['/admin', 'EDITOR'],
  ] as const)('%s is closed to %s', async (route, role) => {
    visit(route, role);
    expect(await forbidden()).toBeInTheDocument();
    expect(analyticsApi.getWriterAnalytics).not.toHaveBeenCalled();
  });

  it.each([
    ['/me/stats', 'WRITER', 'Stats'],
    ['/me/stats', 'ADMIN', 'Stats'],
    ['/editor/stats', 'EDITOR', 'Editorial stats'],
    ['/editor/stats', 'ADMIN', 'Editorial stats'],
    ['/admin', 'ADMIN', 'Dashboard'],
  ] as const)('%s opens for %s', async (route, role, title) => {
    visit(route, role);
    // Lazy chunks can take a moment to import the first time.
    expect(
      await screen.findByRole('heading', { level: 1, name: title }, { timeout: 5000 }),
    ).toBeInTheDocument();
  });
});

describe('analytics navigation', () => {
  const links = (role: Role) =>
    navGroupsFor(role).flatMap((g) => g.items.map((i) => `${i.label} ${i.to}`));

  it('shows Stats, Editorial stats and Dashboard to the right roles', () => {
    expect(links('WRITER')).toContain('Stats /me/stats');
    expect(links('EDITOR')).toContain('Editorial stats /editor/stats');
    expect(links('ADMIN')).toEqual(
      expect.arrayContaining([
        'Stats /me/stats',
        'Editorial stats /editor/stats',
        'Dashboard /admin',
      ]),
    );
    expect(links('READER').some((l) => l.includes('stats'))).toBe(false);
  });

  it('lands admins on the dashboard', () => {
    expect(ROLE_LANDING.ADMIN).toBe('/admin');
  });
});
