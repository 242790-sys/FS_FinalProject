import {
  CircleCheck,
  CircleX,
  Eye,
  Globe,
  Inbox,
  type LucideIcon,
  MessageCircle,
  MessageSquareWarning,
  Reply,
} from 'lucide-react';
import { relativeTime } from '../../lib/articles';
import { formatDateTime } from '../../lib/format';
import { NOTIFICATION_TYPE_LABELS } from '../../lib/notifications';
import type { NotificationDto, NotificationType } from '../../types';
import './Notifications.css';

const ICONS: Record<NotificationType, LucideIcon> = {
  NEW_SUBMISSION: Inbox,
  REVIEW_STARTED: Eye,
  CHANGES_REQUESTED: MessageSquareWarning,
  APPROVED: CircleCheck,
  REJECTED: CircleX,
  PUBLISHED: Globe,
  NEW_COMMENT: MessageCircle,
  COMMENT_REPLY: Reply,
};

/**
 * One notification as a full-width button: type icon, title, relative time.
 * Unread items say "Unread" in text next to the dot, so the state never relies on colour.
 */
export function NotificationItem({
  notification: n,
  now,
  onOpen,
}: {
  notification: NotificationDto;
  now: number;
  onOpen: (n: NotificationDto) => void;
}) {
  const Icon = ICONS[n.type] ?? MessageCircle;
  const unread = !n.readAt;
  return (
    <button
      type="button"
      className="notification-item"
      data-unread={unread || undefined}
      onClick={() => onOpen(n)}
    >
      <Icon size={18} aria-hidden="true" className="notification-icon" />
      <span className="notification-text">
        <span className="visually-hidden">
          {NOTIFICATION_TYPE_LABELS[n.type] ?? 'Notification'}:{' '}
        </span>
        <span className="notification-title">{n.title}</span>
        <span className="notification-meta">
          {unread && (
            <span className="notification-unread">
              <span className="notification-dot" aria-hidden="true" />
              Unread
              <span aria-hidden="true"> · </span>
            </span>
          )}
          <time dateTime={n.createdAt} title={formatDateTime(n.createdAt)}>
            {relativeTime(n.createdAt, Math.max(now, Date.parse(n.createdAt) || 0))}
          </time>
        </span>
      </span>
    </button>
  );
}
