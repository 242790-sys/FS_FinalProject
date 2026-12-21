import { API_BASE_URL } from '../api/client';
import { EDITABLE_STATUSES, type ArticleStatus } from '../types';

/** Writer-facing labels and helper text (docs/05 §6). */
export const STATUS_LABELS: Record<ArticleStatus, string> = {
  DRAFT: 'Draft',
  UNDER_REVIEW: 'In review',
  CHANGES_REQUESTED: 'Changes requested',
  APPROVED: 'Approved',
  PUBLISHED: 'Published',
  REJECTED: 'Not accepted',
};

export function statusHelp(status: ArticleStatus, publishedAt?: string | null): string {
  switch (status) {
    case 'DRAFT':
      return 'Only you can see this.';
    case 'UNDER_REVIEW':
      return "An editor will review it. You can't edit it until they're done.";
    case 'CHANGES_REQUESTED':
      return "Read the editor's notes, make changes, then resubmit.";
    case 'APPROVED':
      return 'Approved and waiting to be published.';
    case 'PUBLISHED':
      return publishedAt
        ? `Live for readers since ${formatShortDate(publishedAt)}.`
        : 'Live for readers.';
    case 'REJECTED':
      return "Read the editor's notes for the reason.";
  }
}

/** Banner text when the editor opens a locked article. */
export function lockedMessage(status: ArticleStatus): string {
  switch (status) {
    case 'UNDER_REVIEW':
      return "In review — you can't edit until an editor responds.";
    case 'APPROVED':
      return "Approved — it's waiting to be published, so it can't be edited.";
    case 'PUBLISHED':
      return "Published — published stories can't be edited.";
    case 'REJECTED':
      return "Not accepted — this story can't be edited. Read the editor's notes for the reason.";
    default:
      return "You can't edit this story.";
  }
}

export function isEditable(status: ArticleStatus): boolean {
  return EDITABLE_STATUSES.includes(status);
}

const shortDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
function formatShortDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : shortDate.format(d);
}

/**
 * Upload paths may come back as `/uploads/x.jpg` or already under the API prefix
 * (`/api/v1/uploads/x.jpg`, proxied by Vite). Absolute URLs pass through.
 */
export function mediaUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  if (/^(https?:|blob:|data:)/i.test(url)) return url;
  if (url.startsWith('/api/')) return url;
  if (url.startsWith('/uploads/')) return `${API_BASE_URL.replace(/\/$/, '')}${url}`;
  return url;
}

/** "just now", "2 min ago", "3 h ago", or a date. */
export function relativeTime(iso: string | number | Date, now: number = Date.now()): string {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return '';
  const diff = Math.max(0, now - t);
  const min = Math.floor(diff / 60_000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} h ago`;
  return formatShortDate(new Date(t).toISOString());
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n.toLocaleString()} ${n === 1 ? one : many}`;
}

// ── Cover image checks (jpg/png/webp ≤ 4 MB) ─────────────────────────────────
// 4 MB keeps an upload under the 4.5 MB request limit of the hosted API (Vercel).

export const COVER_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const COVER_MAX_MB = 4;
export const COVER_MAX_BYTES = COVER_MAX_MB * 1024 * 1024;

/** Returns a message for the writer, or null when the file is fine. */
export function validateCover(file: File): string | null {
  if (!(COVER_TYPES as readonly string[]).includes(file.type)) {
    return 'Use a JPG, PNG or WebP image.';
  }
  if (file.size > COVER_MAX_BYTES) {
    const mb = (file.size / (1024 * 1024)).toFixed(1);
    return `This image is ${mb} MB. Choose one that's ${COVER_MAX_MB} MB or smaller.`;
  }
  return null;
}

/** TipTap's empty document is `<p></p>`; treat it as no body. */
export function isEmptyHtml(html: string | null | undefined): boolean {
  if (!html) return true;
  return html.replace(/<p>\s*<\/p>/g, '').trim() === '';
}

export function countWords(html: string): number {
  const text = html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ');
  return text.split(/\s+/).filter(Boolean).length;
}

/** Writers type tags freely; the server stores a lowercase slug (FR-07.2). */
export function normalizeTag(raw: string): string {
  return raw.trim().replace(/^#/, '').replace(/\s+/g, ' ').toLowerCase().slice(0, 40);
}
