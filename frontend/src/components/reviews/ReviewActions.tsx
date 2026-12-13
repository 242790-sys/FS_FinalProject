import { CircleCheck, CircleX, Globe, Info, MessageSquareWarning } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { noDecisionReason } from '../../lib/reviews';
import type { ArticleStatus, ReviewInput } from '../../types';
import { Button } from '../ui/Button';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { FeedbackDialog } from './FeedbackDialog';
import './ReviewActions.css';

type Pending = 'approve' | 'publish' | 'changes' | 'reject';

export const OWN_ARTICLE_REASON = 'You wrote this story, so another editor needs to review it.';

export interface ReviewActionsProps {
  status: ArticleStatus;
  /** The viewer wrote this article (the server answers 403 CANNOT_REVIEW_OWN_ARTICLE). */
  isOwn?: boolean;
  articleTitle: string;
  /**
   * Sends the decision. Resolve with a message to keep the dialog open and show it
   * there, or with null when the decision went through or the page handled the error.
   */
  onDecide: (input: ReviewInput) => Promise<string | null>;
  /** Extra content under the explanation when decisions aren't possible (e.g. a link). */
  extra?: ReactNode;
  /** A page-level message shown inside the bar, e.g. "another editor decided first". */
  notice?: ReactNode;
}

/**
 * Sticky decision bar for the review workspace: Approve, Approve & publish, Request
 * changes, Reject — four distinct labels (DESIGN.md). Request changes and Reject need
 * written feedback; Reject warns it can't be undone.
 */
export function ReviewActions({
  status,
  isOwn = false,
  articleTitle,
  onDecide,
  extra,
  notice,
}: ReviewActionsProps) {
  const reasonId = useId();
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reason = isOwn ? OWN_ARTICLE_REASON : noDecisionReason(status);
  const canDecide = status === 'UNDER_REVIEW' && !isOwn;

  function open(p: Pending) {
    setError(null);
    setPending(p);
  }

  function close() {
    if (!busy) setPending(null);
  }

  async function run(input: ReviewInput) {
    setBusy(true);
    setError(null);
    try {
      const message = await onDecide(input);
      if (message) setError(message);
      else setPending(null);
    } finally {
      setBusy(false);
    }
  }

  const name = `“${articleTitle}”`;
  const describedBy = canDecide ? undefined : reasonId;

  return (
    <div className="review-actions" role="region" aria-label="Review decision">
      {notice}
      {!canDecide && (
        <div className="review-actions-reason">
          <Info size={18} aria-hidden="true" />
          <div>
            <p id={reasonId}>{reason}</p>
            {extra}
          </div>
        </div>
      )}
      <div className="review-actions-buttons">
        <Button
          variant="primary"
          icon={<CircleCheck size={18} aria-hidden="true" />}
          disabled={!canDecide}
          aria-describedby={describedBy}
          onClick={() => open('approve')}
        >
          Approve
        </Button>
        <Button
          icon={<Globe size={18} aria-hidden="true" />}
          disabled={!canDecide}
          aria-describedby={describedBy}
          onClick={() => open('publish')}
        >
          Approve &amp; publish
        </Button>
        <Button
          icon={<MessageSquareWarning size={18} aria-hidden="true" />}
          disabled={!canDecide}
          aria-describedby={describedBy}
          onClick={() => open('changes')}
        >
          Request changes
        </Button>
        <Button
          variant="danger"
          icon={<CircleX size={18} aria-hidden="true" />}
          disabled={!canDecide}
          aria-describedby={describedBy}
          onClick={() => open('reject')}
        >
          Reject
        </Button>
      </div>

      <ConfirmDialog
        open={pending === 'approve'}
        title="Approve article?"
        confirmLabel="Approve article"
        onConfirm={() => void run({ decision: 'APPROVED' })}
        onCancel={close}
        busy={busy}
        error={error}
      >
        <p>{name} moves to the publish queue. It isn't live until someone publishes it.</p>
      </ConfirmDialog>

      <ConfirmDialog
        open={pending === 'publish'}
        title="Approve and publish?"
        confirmLabel="Approve & publish"
        onConfirm={() => void run({ decision: 'APPROVED', publish: true })}
        onCancel={close}
        busy={busy}
        error={error}
      >
        <p>
          {name} goes live for readers straight away. Published stories can't be edited or
          unpublished.
        </p>
      </ConfirmDialog>

      <FeedbackDialog
        open={pending === 'changes'}
        title="Request changes?"
        confirmLabel="Request changes"
        onSubmit={(feedback) => void run({ decision: 'CHANGES_REQUESTED', feedback })}
        onCancel={close}
        busy={busy}
        error={error}
      >
        <p>The writer gets your notes and can edit {name}, then resubmit it.</p>
      </FeedbackDialog>

      <FeedbackDialog
        open={pending === 'reject'}
        title="Reject article?"
        confirmLabel="Reject article"
        onSubmit={(feedback) => void run({ decision: 'REJECTED', feedback })}
        onCancel={close}
        busy={busy}
        error={error}
      >
        <p>
          This can't be undone. {name} will be marked Not accepted and can't be resubmitted. Tell
          the writer why.
        </p>
      </FeedbackDialog>
    </div>
  );
}
