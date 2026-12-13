import { CircleCheck, CircleX, type LucideIcon, MessageSquareWarning } from 'lucide-react';
import { formatDateTime } from '../../lib/format';
import { DECISION_LABELS } from '../../lib/reviews';
import type { Review, ReviewDecision } from '../../types';
import './ReviewTimeline.css';

const ICONS: Record<ReviewDecision, LucideIcon> = {
  APPROVED: CircleCheck,
  CHANGES_REQUESTED: MessageSquareWarning,
  REJECTED: CircleX,
};

/**
 * Review history as an ordered list, newest first. Each decision is written out next
 * to its icon, so nothing depends on colour (DESIGN.md).
 */
export function ReviewTimeline({
  reviews,
  label = 'Review history',
  emptyText = 'No reviews yet.',
}: {
  reviews: Review[];
  label?: string;
  emptyText?: string;
}) {
  if (reviews.length === 0) return <p className="review-timeline-empty">{emptyText}</p>;
  return (
    <ol className="review-timeline" aria-label={label}>
      {reviews.map((r) => {
        const Icon = ICONS[r.decision];
        return (
          <li key={r.id} className="review-entry" data-decision={r.decision}>
            <p className="review-entry-decision">
              <Icon size={16} aria-hidden="true" />
              <span>{DECISION_LABELS[r.decision]}</span>
            </p>
            <p className="review-entry-meta">
              by {r.reviewer.name}
              <span aria-hidden="true"> · </span>
              <time dateTime={r.createdAt}>{formatDateTime(r.createdAt)}</time>
              {r.versionNumber != null && r.versionNumber > 0 && (
                <>
                  <span aria-hidden="true"> · </span>
                  Version {r.versionNumber}
                </>
              )}
            </p>
            {r.feedback?.trim() ? (
              <p className="review-entry-feedback">{r.feedback}</p>
            ) : (
              <p className="review-entry-meta">No written feedback.</p>
            )}
          </li>
        );
      })}
    </ol>
  );
}
