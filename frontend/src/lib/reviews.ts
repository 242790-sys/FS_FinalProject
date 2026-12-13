import type { ArticleStatus, ReviewDecision, SubmitField, SubmitProblem } from '../types';

/** Decision wording matches the status labels writers see (docs/05 §6). */
export const DECISION_LABELS: Record<ReviewDecision, string> = {
  APPROVED: 'Approved',
  CHANGES_REQUESTED: 'Changes requested',
  REJECTED: 'Not accepted',
};

/** "under an hour", "5 hours", "3 days" — how long something has been waiting. */
export function waitingTime(iso: string | null | undefined, now: number = Date.now()): string {
  if (!iso) return '—';
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return '—';
  const hours = Math.floor(Math.max(0, now - t) / 3_600_000);
  if (hours < 1) return 'under an hour';
  if (hours < 24) return `${hours} ${hours === 1 ? 'hour' : 'hours'}`;
  const days = Math.floor(hours / 24);
  return `${days} ${days === 1 ? 'day' : 'days'}`;
}

/** Order the submit checks appear in the editor, top to bottom. */
const FIELD_ORDER: SubmitField[] = ['title', 'body', 'category', 'tags'];

/** Sorts problems by where the field sits in the editor; unknown fields go last. */
export function sortProblems(problems: SubmitProblem[]): SubmitProblem[] {
  const rank = (f: string) => {
    const i = FIELD_ORDER.indexOf(f as SubmitField);
    return i === -1 ? FIELD_ORDER.length : i;
  };
  return [...problems].sort((a, b) => rank(a.field) - rank(b.field));
}

/** Why an editor can't decide on an article in this status. */
export function noDecisionReason(status: ArticleStatus): string {
  switch (status) {
    case 'DRAFT':
      return "This story is a draft. The writer hasn't submitted it for review.";
    case 'CHANGES_REQUESTED':
      return 'Changes were requested. You can review it again after the writer resubmits.';
    case 'APPROVED':
      return 'This story is already approved and waiting in the publish queue.';
    case 'PUBLISHED':
      return 'This story is already published.';
    case 'REJECTED':
      return "This story wasn't accepted. No further decisions can be made.";
    case 'UNDER_REVIEW':
      return '';
  }
}
