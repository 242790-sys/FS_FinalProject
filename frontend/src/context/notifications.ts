import { createContext, useContext } from 'react';

/** FR-09: delivery is polling every 30 s. */
export const POLL_INTERVAL_MS = 30_000;

export interface NotificationsValue {
  /** Unread notifications for the logged-in user (0 when logged out). */
  unreadCount: number;
  /** Fetch the count now (e.g. when the panel opens). */
  refresh: () => Promise<void>;
  /** Mark one notification read on the server and lower the count. */
  markRead: (id: string) => Promise<void>;
  /** Mark everything read on the server and reset the count. */
  markAllRead: () => Promise<void>;
}

const noop = async () => {};

/** Used when no provider is mounted (isolated component tests): no count, no requests. */
const FALLBACK: NotificationsValue = {
  unreadCount: 0,
  refresh: noop,
  markRead: noop,
  markAllRead: noop,
};

export const NotificationContext = createContext<NotificationsValue | null>(null);

export function useNotifications(): NotificationsValue {
  return useContext(NotificationContext) ?? FALLBACK;
}

/** Badge text: "3", or "9+" above nine. */
export function countLabel(count: number): string {
  return count > 9 ? '9+' : String(count);
}
