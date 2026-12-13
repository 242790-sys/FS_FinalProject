import type { NotificationType } from '../types';

/** Short plain label per type, read before the title by screen readers. */
export const NOTIFICATION_TYPE_LABELS: Record<NotificationType, string> = {
  NEW_SUBMISSION: 'New submission',
  REVIEW_STARTED: 'Review started',
  CHANGES_REQUESTED: 'Changes requested',
  APPROVED: 'Approved',
  REJECTED: 'Not accepted',
  PUBLISHED: 'Published',
  NEW_COMMENT: 'New comment',
  COMMENT_REPLY: 'Reply',
};

/**
 * Only same-origin app paths are followed ("/write/1#feedback"); anything else
 * (absolute URLs, "//host") is ignored so a notification can't send people off-site.
 */
export function safeNotificationLink(link: string | null | undefined): string | null {
  if (!link || !link.startsWith('/') || link.startsWith('//') || link.startsWith('/\\'))
    return null;
  return link;
}

/** Accessible name for the top-bar bell: "Notifications, 3 unread". */
export function bellLabel(count: number): string {
  return count > 0 ? `Notifications, ${count} unread` : 'Notifications';
}
