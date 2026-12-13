import type { NotificationDto, Paginated } from '../types';
import { api } from './client';

/** The caller's notifications, newest first. */
export async function listNotifications(
  query: { unread?: boolean; page?: number; limit?: number } = {},
): Promise<Paginated<NotificationDto>> {
  const params: Record<string, unknown> = { page: query.page, limit: query.limit };
  if (query.unread) params.unread = true;
  const res = await api.get<Paginated<NotificationDto>>('/notifications', { params });
  return res.data;
}

/** Polled every 30 s by the NotificationProvider. */
export async function getUnreadCount(): Promise<number> {
  const res = await api.get<{ count: number }>('/notifications/unread-count');
  return Number(res.data?.count) || 0;
}

export async function markNotificationRead(id: string): Promise<void> {
  await api.patch(`/notifications/${encodeURIComponent(id)}/read`);
}

export async function markAllNotificationsRead(): Promise<void> {
  await api.patch('/notifications/read-all');
}
