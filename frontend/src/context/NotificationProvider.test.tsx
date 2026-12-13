import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as notificationsApi from '../api/notifications';
import { fakeAuth, makeUser } from '../test/utils';
import { AuthContext } from './auth';
import { NotificationProvider } from './NotificationProvider';
import { POLL_INTERVAL_MS, useNotifications } from './notifications';

vi.mock('../api/notifications', () => ({
  getUnreadCount: vi.fn(),
  markNotificationRead: vi.fn().mockResolvedValue(undefined),
  markAllNotificationsRead: vi.fn().mockResolvedValue(undefined),
  listNotifications: vi.fn(),
}));

let hidden = false;

function setHidden(value: boolean) {
  hidden = value;
  document.dispatchEvent(new Event('visibilitychange'));
}

function Count() {
  const { unreadCount } = useNotifications();
  return <p data-testid="count">{unreadCount}</p>;
}

function renderProvider(loggedIn = true) {
  const auth = fakeAuth(
    loggedIn ? { user: makeUser('WRITER'), status: 'authenticated' } : undefined,
  );
  return render(
    <AuthContext.Provider value={auth}>
      <NotificationProvider>
        <Count />
      </NotificationProvider>
    </AuthContext.Provider>,
  );
}

const flush = () =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });

describe('NotificationProvider', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    hidden = false;
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
    vi.mocked(notificationsApi.getUnreadCount).mockReset().mockResolvedValue(3);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('fetches the unread count on login and polls every 30 seconds', async () => {
    renderProvider();
    await flush();
    expect(notificationsApi.getUnreadCount).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('count')).toHaveTextContent('3');

    vi.mocked(notificationsApi.getUnreadCount).mockResolvedValue(5);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS - 1);
    });
    expect(notificationsApi.getUnreadCount).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(notificationsApi.getUnreadCount).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId('count')).toHaveTextContent('5');

    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 2);
    });
    expect(notificationsApi.getUnreadCount).toHaveBeenCalledTimes(4);
  });

  it('pauses while the tab is hidden and refreshes when it is visible again', async () => {
    renderProvider();
    await flush();
    expect(notificationsApi.getUnreadCount).toHaveBeenCalledTimes(1);

    act(() => setHidden(true));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 4);
    });
    expect(notificationsApi.getUnreadCount).toHaveBeenCalledTimes(1);

    act(() => setHidden(false));
    await flush();
    expect(notificationsApi.getUnreadCount).toHaveBeenCalledTimes(2);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    });
    expect(notificationsApi.getUnreadCount).toHaveBeenCalledTimes(3);
  });

  it('refreshes when the window regains focus', async () => {
    renderProvider();
    await flush();
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    await flush();
    expect(notificationsApi.getUnreadCount).toHaveBeenCalledTimes(2);
  });

  it('does not poll when logged out', async () => {
    renderProvider(false);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 2);
    });
    expect(notificationsApi.getUnreadCount).not.toHaveBeenCalled();
    expect(screen.getByTestId('count')).toHaveTextContent('0');
  });
});
