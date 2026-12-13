import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as notificationsApi from '../api/notifications';
import { useAuth } from './auth';
import { NotificationContext, POLL_INTERVAL_MS, type NotificationsValue } from './notifications';

/**
 * Unread-notification count for the top bar (docs/02 §2.2).
 * While someone is logged in it polls every 30 s, but only while the tab is visible:
 * the timer stops when `document.hidden` and restarts (with an immediate fetch) when
 * the tab comes back. Window focus also refreshes.
 */
export function NotificationProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  // Tagged with the user it belongs to, so a stale count never shows after logout/login.
  const [state, setState] = useState<{ userId: string | null; count: number }>({
    userId: null,
    count: 0,
  });
  const inFlight = useRef(false);
  const unreadCount = userId && state.userId === userId ? state.count : 0;

  const refresh = useCallback((): Promise<void> => {
    if (!userId || inFlight.current) return Promise.resolve();
    inFlight.current = true;
    return notificationsApi
      .getUnreadCount()
      .then((count) => setState({ userId, count }))
      .catch(() => {
        // Keep the last known count; the next poll tries again.
      })
      .finally(() => {
        inFlight.current = false;
      });
  }, [userId]);

  useEffect(() => {
    if (!userId) return;
    let timer: number | undefined;
    const start = () => {
      if (timer === undefined) timer = window.setInterval(() => void refresh(), POLL_INTERVAL_MS);
    };
    const stop = () => {
      if (timer !== undefined) window.clearInterval(timer);
      timer = undefined;
    };
    const onVisibility = () => {
      if (document.hidden) {
        stop();
      } else {
        void refresh();
        start();
      }
    };
    const onFocus = () => void refresh();

    void refresh();
    if (!document.hidden) start();
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', onFocus);
    return () => {
      stop();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', onFocus);
    };
  }, [userId, refresh]);

  const markRead = useCallback(
    async (id: string) => {
      await notificationsApi.markNotificationRead(id);
      setState((s) => ({ userId, count: s.userId === userId ? Math.max(0, s.count - 1) : 0 }));
    },
    [userId],
  );

  const markAllRead = useCallback(async () => {
    await notificationsApi.markAllNotificationsRead();
    setState({ userId, count: 0 });
  }, [userId]);

  const value = useMemo<NotificationsValue>(
    () => ({ unreadCount, refresh, markRead, markAllRead }),
    [unreadCount, refresh, markRead, markAllRead],
  );

  return <NotificationContext.Provider value={value}>{children}</NotificationContext.Provider>;
}
