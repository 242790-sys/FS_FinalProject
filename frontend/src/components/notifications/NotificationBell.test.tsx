import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as notificationsApi from '../../api/notifications';
import { NotificationContext, type NotificationsValue } from '../../context/notifications';
import { makeNotification } from '../../test/comments';
import { page } from '../../test/fixtures';
import { makeUser, renderWithProviders } from '../../test/utils';
import { NotificationBell } from './NotificationBell';

vi.mock('../../api/notifications', () => ({
  listNotifications: vi.fn(),
  getUnreadCount: vi.fn(),
  markNotificationRead: vi.fn(),
  markAllNotificationsRead: vi.fn(),
}));

function WhereAmI() {
  const location = useLocation();
  return <p data-testid="location">{`${location.pathname}${location.hash}`}</p>;
}

function renderBell(value: Partial<NotificationsValue> = {}) {
  const ctx: NotificationsValue = {
    unreadCount: 0,
    refresh: vi.fn().mockResolvedValue(undefined),
    markRead: vi.fn().mockResolvedValue(undefined),
    markAllRead: vi.fn().mockResolvedValue(undefined),
    ...value,
  };
  renderWithProviders(
    <NotificationContext.Provider value={ctx}>
      <NotificationBell />
      <Routes>
        <Route path="*" element={<WhereAmI />} />
      </Routes>
    </NotificationContext.Provider>,
    { auth: { user: makeUser('WRITER'), status: 'authenticated' } },
  );
  return ctx;
}

const originalMatchMedia = window.matchMedia;

function mockNarrow(narrow: boolean) {
  window.matchMedia = ((query: string) => ({
    matches: narrow && query.includes('max-width: 767px'),
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  })) as typeof window.matchMedia;
}

describe('NotificationBell', () => {
  beforeEach(() => {
    vi.mocked(notificationsApi.listNotifications).mockResolvedValue(
      page([
        makeNotification(),
        makeNotification({
          id: 'n-2',
          type: 'PUBLISHED',
          title: 'Your story is live',
          link: '/article/learning',
          readAt: '2026-12-09T10:00:00Z',
        }),
      ]),
    );
  });

  afterEach(() => {
    window.matchMedia = originalMatchMedia;
  });

  it('shows the unread count as text and in the accessible name', () => {
    renderBell({ unreadCount: 3 });
    const bell = screen.getByRole('button', { name: 'Notifications, 3 unread' });
    expect(bell).toHaveTextContent('3');
  });

  it('caps the badge at 9+', () => {
    renderBell({ unreadCount: 14 });
    expect(screen.getByRole('button', { name: 'Notifications, 14 unread' })).toHaveTextContent(
      '9+',
    );
  });

  it('has a plain label with no badge at zero', () => {
    renderBell({ unreadCount: 0 });
    const bell = screen.getByRole('button', { name: 'Notifications' });
    expect(bell).toHaveTextContent('');
  });

  it('opens a panel listing notifications, unread marked in text', async () => {
    const user = userEvent.setup();
    renderBell({ unreadCount: 1 });
    await user.click(screen.getByRole('button', { name: 'Notifications, 1 unread' }));
    const panel = await screen.findByRole('dialog', { name: 'Notifications' });
    expect(panel).toHaveFocus();
    const items = await within(panel).findAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent('Unread');
    expect(items[1]).not.toHaveTextContent('Unread');
    expect(within(panel).getByRole('link', { name: 'See all notifications' })).toHaveAttribute(
      'href',
      '/notifications',
    );
  });

  it('marks a notification read and goes to its link', async () => {
    const user = userEvent.setup();
    const ctx = renderBell({ unreadCount: 1 });
    await user.click(screen.getByRole('button', { name: 'Notifications, 1 unread' }));
    const panel = await screen.findByRole('dialog', { name: 'Notifications' });
    await user.click(await within(panel).findByRole('button', { name: /Changes requested on/ }));
    expect(ctx.markRead).toHaveBeenCalledWith('n-1');
    expect(screen.getByTestId('location')).toHaveTextContent('/write/art-1#feedback');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('does not mark an already-read notification again', async () => {
    const user = userEvent.setup();
    const ctx = renderBell({ unreadCount: 1 });
    await user.click(screen.getByRole('button', { name: /Notifications/ }));
    const panel = await screen.findByRole('dialog', { name: 'Notifications' });
    await user.click(await within(panel).findByRole('button', { name: /Your story is live/ }));
    expect(ctx.markRead).not.toHaveBeenCalled();
    expect(screen.getByTestId('location')).toHaveTextContent('/article/learning');
  });

  it('marks all as read', async () => {
    const user = userEvent.setup();
    const ctx = renderBell({ unreadCount: 1 });
    await user.click(screen.getByRole('button', { name: /Notifications/ }));
    const panel = await screen.findByRole('dialog', { name: 'Notifications' });
    await within(panel).findAllByRole('listitem');
    await user.click(within(panel).getByRole('button', { name: 'Mark all as read' }));
    expect(ctx.markAllRead).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(within(panel).getByRole('list')).not.toHaveTextContent('Unread'));
  });

  it('closes on Escape and returns focus to the bell', async () => {
    const user = userEvent.setup();
    renderBell({ unreadCount: 1 });
    const bell = screen.getByRole('button', { name: /Notifications/ });
    await user.click(bell);
    await screen.findByRole('dialog', { name: 'Notifications' });
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(bell).toHaveFocus();
    expect(bell).toHaveAttribute('aria-expanded', 'false');
  });

  it('is a link to the notifications page on narrow screens', () => {
    mockNarrow(true);
    renderBell({ unreadCount: 2 });
    const link = screen.getByRole('link', { name: 'Notifications, 2 unread' });
    expect(link).toHaveAttribute('href', '/notifications');
    expect(link).toHaveTextContent('2');
  });
});
