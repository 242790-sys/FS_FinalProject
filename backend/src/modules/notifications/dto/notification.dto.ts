import { Notification } from '../entities/notification.entity';

export interface NotificationDto {
  id: string;
  type: string;
  title: string;
  link: string | null;
  articleId: string | null;
  readAt: Date | null;
  createdAt: Date;
}

export interface UnreadCountDto {
  count: number;
}

export interface ReadAllResultDto {
  /** How many notifications were marked as read by this call. */
  updated: number;
}

export function toNotificationDto(n: Notification): NotificationDto {
  return {
    id: n.id,
    type: n.type,
    title: n.title,
    link: n.link ?? null,
    articleId: n.articleId ?? null,
    readAt: n.readAt ?? null,
    createdAt: n.createdAt,
  };
}
