import { diffWords } from 'diff';
import type { ArticleDetail, ArticleVersionSummary, UserDto, VersionReason } from '../types';
import { isEditable, STATUS_LABELS } from './articles';

const REASON_LABELS: Record<VersionReason, string> = {
  CREATE: 'First saved',
  SAVE: 'Saved',
  SUBMIT: 'Submitted for review',
  RESTORE: 'Restored',
  PUBLISH: 'Published',
};

/** Plain wording for why a version exists, e.g. "Restored from v3". */
export function versionReasonLabel(v: Pick<ArticleVersionSummary, 'reason' | 'restoredFrom'>) {
  if (v.reason === 'RESTORE' && v.restoredFrom != null) return `Restored from v${v.restoredFrom}`;
  return REASON_LABELS[v.reason] ?? 'Saved';
}

export type RestoreCheck = { allowed: true } | { allowed: false; reason: string };

/**
 * Whether the signed-in user may restore a version (docs/05 §5, docs/04 §6): the author
 * while the story is editable, or an admin. The server checks again.
 */
export function restoreCheck(
  article: Pick<ArticleDetail, 'status' | 'author'>,
  user: Pick<UserDto, 'id' | 'role'> | null,
): RestoreCheck {
  if (!user) return { allowed: false, reason: 'Log in to restore a version.' };
  if (user.role === 'ADMIN') return { allowed: true };
  if (article.author.id !== user.id) {
    return { allowed: false, reason: 'Only the author can restore a version of this story.' };
  }
  if (!isEditable(article.status)) {
    return {
      allowed: false,
      reason: `This story is ${STATUS_LABELS[article.status].toLowerCase()}, so it can't be changed. You can restore a version while it's a draft or has changes requested.`,
    };
  }
  return { allowed: true };
}

const BLOCK_END = /<\/(p|h[1-6]|li|blockquote|pre|div|ul|ol|figure|figcaption|tr)>/gi;

/**
 * Readable plain text from article HTML: one paragraph per block, single spaces inside.
 * Uses the DOM parser, so nothing in the HTML is executed or rendered.
 */
export function htmlToText(html: string | null | undefined): string {
  if (!html) return '';
  const marked = html.replace(/<br\s*\/?>/gi, '\n').replace(BLOCK_END, '$&\n\n');
  const doc = new DOMParser().parseFromString(marked, 'text/html');
  const text = doc.body.textContent ?? '';
  return text
    .split(/\n{2,}/)
    .map((block) =>
      block
        .split('\n')
        .map((line) => line.replace(/[ \t\u00a0]+/g, ' ').trim())
        .filter(Boolean)
        .join('\n'),
    )
    .filter(Boolean)
    .join('\n\n');
}

export interface DiffPart {
  value: string;
  kind: 'same' | 'added' | 'removed';
}

/** Word-level changes going from `before` to `after`. */
export function diffText(before: string, after: string): DiffPart[] {
  return diffWords(before, after).map((c) => ({
    value: c.value,
    kind: c.added ? 'added' : c.removed ? 'removed' : 'same',
  }));
}

export function hasChanges(parts: DiffPart[]): boolean {
  return parts.some((p) => p.kind !== 'same');
}
