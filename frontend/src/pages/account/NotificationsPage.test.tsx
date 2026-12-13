import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes, useLocation } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as notificationsApi from '../../api/notifications';
import { NotificationContext, type NotificationsValue } from '../../context/notifications';
import { makeNotification } from '../../test/comments';
import { page } from '../../test/fixtures';
import { makeUser, renderWithProviders } from '../../test/utils';
import NotificationsPage from './NotificationsPage';
import { expectNoAxeViolations } from '../../test/axe';

vi.mock('../../api/notifications', () => ({ listNotifications: vi.fn() }));

function WhereAmI() {
  const location = useLocation();
  return <p data-testid="location">{location.pathname}</p>;
}

function renderPage(route = '/notifications', value: Partial<NotificationsValue> = {}) {
  const ctx: NotificationsValue = {
    unreadCount: 1,
    refresh: vi.fn().mockResolvedValue(undefined),
    markRead: vi.fn().mockResolvedValue(undefined),
    markAllRead: vi.fn().mockResolvedValue(undefined),
    ...value,
  };
  renderWithProviders(
    <NotificationContext.Provider value={ctx}>
      <Routes>
        <Route path="/notifications" element={<NotificationsPage />} />
        <Route path="*" element={<WhereAmI />} />
      </Routes>
    </NotificationContext.Provider>,
    { route, auth: { user: makeUser('WRITER'), status: 'authenticated' } },
  );
  return ctx;
}

describe('NotificationsPage', () => {
  beforeEach(() => {
    vi.mocked(notificationsApi.listNotifications)
      .mockReset()
      .mockResolvedValue(
        page([
          makeNotification(),
          makeNotification({ id: 'n-2', title: 'Old news', readAt: '2026-12-01T00:00:00Z' }),
        ]),
      );
  });

  it('lists notifications with unread marked in text', async () => {
    renderPage();
    const list = await screen.findByRole('list', { name: 'Notifications' });
    const items = within(list).getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('Unread');
    expect(items[1]).not.toHaveTextContent('Unread');
    expect(notificationsApi.listNotifications).toHaveBeenCalledWith({
      unread: false,
      page: 1,
      limit: 20,
    });
    await expectNoAxeViolations(document.body);
  });

  it('filters to unread only', async () => {
    renderPage('/notifications?filter=unread');
    await screen.findByRole('list', { name: 'Notifications' });
    expect(notificationsApi.listNotifications).toHaveBeenCalledWith({
      unread: true,
      page: 1,
      limit: 20,
    });
    expect(screen.getByRole('link', { name: 'Unread' })).toHaveAttribute('aria-current', 'page');
  });

  it('marks one read and opens its link', async () => {
    const user = userEvent.setup();
    const ctx = renderPage();
    await user.click(await screen.findByRole('button', { name: /Changes requested on/ }));
    expect(ctx.markRead).toHaveBeenCalledWith('n-1');
    expect(screen.getByTestId('location')).toHaveTextContent('/write/art-1');
  });

  it('marks all as read', async () => {
    const user = userEvent.setup();
    const ctx = renderPage();
    await screen.findByRole('list', { name: 'Notifications' });
    await user.click(screen.getByRole('button', { name: 'Mark all as read' }));
    expect(ctx.markAllRead).toHaveBeenCalled();
    await waitFor(() =>
      expect(screen.getByRole('list', { name: 'Notifications' })).not.toHaveTextContent('Unread'),
    );
  });
});
