import {
  CircleCheck,
  CircleX,
  Clock,
  Globe,
  type LucideIcon,
  MessageSquareWarning,
  PencilLine,
} from 'lucide-react';
import { STATUS_LABELS } from '../../lib/articles';
import type { ArticleStatus } from '../../types';
import './StatusBadge.css';

const ICONS: Record<ArticleStatus, LucideIcon> = {
  DRAFT: PencilLine,
  UNDER_REVIEW: Clock,
  CHANGES_REQUESTED: MessageSquareWarning,
  APPROVED: CircleCheck,
  PUBLISHED: Globe,
  REJECTED: CircleX,
};

/**
 * Icon + text label (docs/05 §6). Published/Approved use the pale-green fill;
 * every other status is a neutral outline. Never colour alone.
 */
export function StatusBadge({ status }: { status: ArticleStatus }) {
  const Icon = ICONS[status];
  const positive = status === 'PUBLISHED' || status === 'APPROVED';
  return (
    <span className={`status-badge${positive ? ' is-positive' : ''}`} data-status={status}>
      <Icon size={14} aria-hidden="true" strokeWidth={2} />
      <span>{STATUS_LABELS[status]}</span>
    </span>
  );
}
