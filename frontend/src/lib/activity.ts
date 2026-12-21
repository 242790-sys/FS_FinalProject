import { humanize } from './format';
import { ROLE_LABELS, type ActivityLog, type Role } from '../types';

/**
 * Helpers for the admin activity log (FR-12, `/admin/activity`): URL ↔ filters,
 * readable action phrases, entity links and metadata formatting.
 */

export const ACTIVITY_ENTITY_TYPES = [
  'ARTICLE',
  'USER',
  'COMMENT',
  'CATEGORY',
  'TAG',
  'COMMUNITY',
] as const;

/** Every action the backend records (backend `activity-log.constants.ts`); used when `/actions` is missing. */
export const KNOWN_ACTIVITY_ACTIONS = [
  'ARTICLE_CREATED',
  'ARTICLE_UPDATED',
  'ARTICLE_COVER_UPDATED',
  'ARTICLE_SUBMITTED',
  'REVIEW_STARTED',
  'ARTICLE_CHANGES_REQUESTED',
  'ARTICLE_APPROVED',
  'ARTICLE_REJECTED',
  'ARTICLE_PUBLISHED',
  'ARTICLE_REOPENED',
  'ARTICLE_VERSION_RESTORED',
  'ARTICLE_DELETED',
  'COMMENT_HIDDEN',
  'COMMENT_RESTORED',
  'COMMENT_DELETED',
  'CATEGORY_CREATED',
  'CATEGORY_UPDATED',
  'CATEGORY_DELETED',
  'TAG_RENAMED',
  'TAG_DELETED',
  'COMMUNITY_CREATED',
  'COMMUNITY_UPDATED',
  'COMMUNITY_ARCHIVED',
  'COMMUNITY_REOPENED',
  'COMMUNITY_ROLE_CHANGED',
  'COMMUNITY_TRANSFERRED',
  'COMMUNITY_POST_HIDDEN',
  'COMMUNITY_POST_RESTORED',
  'COMMUNITY_POST_DELETED',
  'COMMUNITY_COMMENT_HIDDEN',
  'COMMUNITY_COMMENT_RESTORED',
  'COMMUNITY_COMMENT_DELETED',
  'USER_REGISTERED',
  'USER_LOGIN',
  'USER_PASSWORD_CHANGED',
  'USER_ROLE_CHANGED',
  'USER_DEACTIVATED',
  'USER_REACTIVATED',
] as const;

/** Verb phrase that reads after the actor's name: "Wren Hayes submitted …". */
const PHRASES: Record<string, string> = {
  ARTICLE_CREATED: 'started a story',
  ARTICLE_UPDATED: 'edited a story',
  ARTICLE_COVER_UPDATED: 'changed the cover of a story',
  ARTICLE_SUBMITTED: 'submitted a story for review',
  REVIEW_STARTED: 'started reviewing a story',
  ARTICLE_CHANGES_REQUESTED: 'asked for changes to a story',
  ARTICLE_APPROVED: 'approved a story',
  ARTICLE_REJECTED: "didn't accept a story",
  ARTICLE_PUBLISHED: 'published a story',
  ARTICLE_REOPENED: 'reopened a story',
  ARTICLE_VERSION_RESTORED: 'restored an earlier version of a story',
  ARTICLE_DELETED: 'deleted a story',
  COMMENT_HIDDEN: 'hid a comment',
  COMMENT_RESTORED: 'restored a comment',
  COMMENT_DELETED: 'deleted a comment',
  CATEGORY_CREATED: 'created a category',
  CATEGORY_UPDATED: 'edited a category',
  CATEGORY_DELETED: 'deleted a category',
  TAG_RENAMED: 'renamed a tag',
  TAG_DELETED: 'deleted a tag',
  COMMUNITY_CREATED: 'created a community',
  COMMUNITY_UPDATED: 'edited a community',
  COMMUNITY_ARCHIVED: 'archived a community',
  COMMUNITY_REOPENED: 'reopened a community',
  COMMUNITY_ROLE_CHANGED: 'changed a role in a community',
  COMMUNITY_TRANSFERRED: 'handed over a community',
  COMMUNITY_POST_HIDDEN: 'hid a post in a community',
  COMMUNITY_POST_RESTORED: 'restored a post in a community',
  COMMUNITY_POST_DELETED: 'deleted a post in a community',
  COMMUNITY_COMMENT_HIDDEN: 'hid a comment in a community',
  COMMUNITY_COMMENT_RESTORED: 'restored a comment in a community',
  COMMUNITY_COMMENT_DELETED: 'deleted a comment in a community',
  USER_REGISTERED: 'created an account',
  USER_LOGIN: 'logged in',
  USER_PASSWORD_CHANGED: 'changed their password',
  USER_ROLE_CHANGED: "changed someone's role",
  USER_DEACTIVATED: 'deactivated an account',
  USER_REACTIVATED: 'reactivated an account',
};

/** Short label for filter options: ARTICLE_CHANGES_REQUESTED → "Changes requested (story)". */
const ACTION_LABELS: Record<string, string> = {
  ARTICLE_CREATED: 'Story started',
  ARTICLE_UPDATED: 'Story edited',
  ARTICLE_COVER_UPDATED: 'Cover changed',
  ARTICLE_SUBMITTED: 'Submitted for review',
  REVIEW_STARTED: 'Review started',
  ARTICLE_CHANGES_REQUESTED: 'Changes requested',
  ARTICLE_APPROVED: 'Approved',
  ARTICLE_REJECTED: 'Not accepted',
  ARTICLE_PUBLISHED: 'Published',
  ARTICLE_REOPENED: 'Reopened',
  ARTICLE_VERSION_RESTORED: 'Version restored',
  ARTICLE_DELETED: 'Story deleted',
  COMMENT_HIDDEN: 'Comment hidden',
  COMMENT_RESTORED: 'Comment restored',
  COMMENT_DELETED: 'Comment deleted',
  CATEGORY_CREATED: 'Category created',
  CATEGORY_UPDATED: 'Category edited',
  CATEGORY_DELETED: 'Category deleted',
  TAG_RENAMED: 'Tag renamed',
  TAG_DELETED: 'Tag deleted',
  COMMUNITY_CREATED: 'Community created',
  COMMUNITY_UPDATED: 'Community edited',
  COMMUNITY_ARCHIVED: 'Community archived',
  COMMUNITY_REOPENED: 'Community reopened',
  COMMUNITY_ROLE_CHANGED: 'Community role changed',
  COMMUNITY_TRANSFERRED: 'Community handed over',
  COMMUNITY_POST_HIDDEN: 'Community post hidden',
  COMMUNITY_POST_RESTORED: 'Community post restored',
  COMMUNITY_POST_DELETED: 'Community post deleted',
  COMMUNITY_COMMENT_HIDDEN: 'Community comment hidden',
  COMMUNITY_COMMENT_RESTORED: 'Community comment restored',
  COMMUNITY_COMMENT_DELETED: 'Community comment deleted',
  USER_REGISTERED: 'Account created',
  USER_LOGIN: 'Logged in',
  USER_PASSWORD_CHANGED: 'Password changed',
  USER_ROLE_CHANGED: 'Role changed',
  USER_DEACTIVATED: 'Account deactivated',
  USER_REACTIVATED: 'Account reactivated',
};

export function actionPhrase(action: string): string {
  return PHRASES[action] ?? humanize(action).toLowerCase();
}

export function actionLabel(action: string): string {
  return ACTION_LABELS[action] ?? humanize(action);
}

const ENTITY_LABELS: Record<string, string> = {
  ARTICLE: 'Story',
  USER: 'User',
  COMMENT: 'Comment',
  CATEGORY: 'Category',
  TAG: 'Tag',
  COMMUNITY: 'Community',
};

export function entityLabel(type: string): string {
  return ENTITY_LABELS[type] ?? humanize(type);
}

// ── Normalising the API row ─────────────────────────────────────────────────

export interface ActivityRow {
  id: string;
  at: string;
  actor: { id: string; name: string; role: Role | null; email?: string } | null;
  action: string;
  entityType: string;
  entityId: string | null;
  entityTitle: string | null;
  ip: string | null;
  meta: Record<string, unknown>;
}

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null);

/**
 * The backend has returned `createdAt` + `metadata`; docs/04 and the M9 brief name them
 * `at` + `meta` (with optional `entityTitle`, `ip`). Accept both so either shape renders.
 */
export function normalizeActivity(raw: ActivityLog): ActivityRow {
  const meta = (raw.meta ?? raw.metadata ?? {}) as Record<string, unknown>;
  const actor = raw.actor
    ? {
        id: raw.actor.id,
        name: raw.actor.name,
        email: raw.actor.email,
        role: (raw.actor.role as Role | undefined) ?? null,
      }
    : null;
  const entityTitle =
    str(raw.entityTitle) ??
    str(meta.title) ??
    str(meta.name) ??
    (raw.entityType === 'USER' && actor && raw.entityId === actor.id ? actor.name : null);
  return {
    id: String(raw.id),
    at: raw.at ?? raw.createdAt ?? '',
    actor,
    action: raw.action,
    entityType: raw.entityType,
    entityId: raw.entityId ?? null,
    entityTitle,
    ip: str(raw.ip) ?? str(raw.ipHash),
    meta,
  };
}

export function roleLabel(role: Role | null | undefined): string | null {
  return role ? (ROLE_LABELS[role] ?? humanize(role)) : null;
}

/**
 * Where the entity can be opened, or null when there is nowhere useful to go.
 * Deleted things have no page; stories open in the review workspace (admins can read
 * any status there) or on the reader page when a slug is known and the story is live.
 */
export function entityHref(row: ActivityRow): string | null {
  if (!row.entityId) return null;
  if (/_DELETED$/.test(row.action)) return null;
  switch (row.entityType) {
    case 'ARTICLE': {
      const slug = str(row.meta.slug);
      if (slug && row.action === 'ARTICLE_PUBLISHED') return `/article/${encodeURIComponent(slug)}`;
      return `/editor/review/${encodeURIComponent(row.entityId)}`;
    }
    case 'USER': {
      const q = row.entityTitle ?? '';
      return q ? `/admin/users?q=${encodeURIComponent(q)}` : '/admin/users';
    }
    case 'COMMENT': {
      const articleId = str(row.meta.articleId) ?? str(row.meta.article_id);
      return articleId ? `/editor/review/${encodeURIComponent(articleId)}` : '/editor/moderation';
    }
    case 'CATEGORY':
    case 'TAG':
      return '/admin/taxonomy';
    case 'COMMUNITY': {
      const slug = row.meta?.slug;
      return typeof slug === 'string' ? `/communities/${encodeURIComponent(slug)}` : '/communities';
    }
    default:
      return null;
  }
}

// ── Metadata → readable key/value pairs ─────────────────────────────────────

const META_KEYS: Record<string, string> = {
  from: 'From',
  to: 'To',
  title: 'Title',
  name: 'Name',
  slug: 'Slug',
  status: 'Status',
  role: 'Role',
  fields: 'Changed fields',
  feedback: 'Feedback',
  reviewId: 'Review',
  reviewer_id: 'Reviewer',
  reviewerId: 'Reviewer',
  articleId: 'Story',
  type: 'Type',
  removed: 'Cover removed',
  version: 'Version',
  versionNumber: 'Version',
  newVersion: 'New version',
  decision: 'Decision',
  aiLabel: 'AI label',
  ai_label: 'AI label',
};

const STATUS_WORDS: Record<string, string> = {
  DRAFT: 'Draft',
  IN_REVIEW: 'In review',
  CHANGES_REQUESTED: 'Changes requested',
  APPROVED: 'Approved',
  PUBLISHED: 'Published',
  REJECTED: 'Not accepted',
};

function metaKeyLabel(key: string): string {
  if (META_KEYS[key]) return META_KEYS[key];
  const spaced = key
    .replace(/_/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

/** Turns any JSON value into a short readable string (no raw JSON). */
export function metaValueText(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'number') return value.toLocaleString();
  if (typeof value === 'string') {
    if (STATUS_WORDS[value]) return STATUS_WORDS[value];
    if (/^[A-Z][A-Z_]+$/.test(value)) return roleLabel(value as Role) ?? humanize(value);
    return value;
  }
  if (Array.isArray(value)) {
    return value.length ? value.map(metaValueText).join(', ') : 'None';
  }
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    if (typeof obj.name === 'string') {
      return typeof obj.slug === 'string' ? `${obj.name} (${obj.slug})` : obj.name;
    }
    return Object.entries(obj)
      .map(([k, v]) => `${metaKeyLabel(k)}: ${metaValueText(v)}`)
      .join('; ');
  }
  return String(value);
}

/** `from`/`to` first (the status or role change), then the rest in insertion order. */
export function metaEntries(
  meta: Record<string, unknown>,
): { key: string; label: string; value: string }[] {
  const keys = Object.keys(meta);
  const ordered = [
    ...keys.filter((k) => k === 'from'),
    ...keys.filter((k) => k === 'to'),
    ...keys.filter((k) => k !== 'from' && k !== 'to'),
  ];
  return ordered.map((key) => ({ key, label: metaKeyLabel(key), value: metaValueText(meta[key]) }));
}

/** "Draft → In review" when the entry records a change, else null. */
export function changeSummary(meta: Record<string, unknown>): string | null {
  if (!('from' in meta) && !('to' in meta)) return null;
  const from = 'from' in meta ? metaValueText(meta.from) : '—';
  const to = 'to' in meta ? metaValueText(meta.to) : '—';
  return `${from} → ${to}`;
}

// ── URL ↔ filters ───────────────────────────────────────────────────────────

export interface ActivityFilters {
  actor: string;
  actorName: string;
  actions: string[];
  entityType: string;
  entityId: string;
  from: string;
  to: string;
  page: number;
  limit: number;
}

export const ACTIVITY_PAGE_SIZES = [20, 50, 100];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function positiveInt(value: string | null, fallback: number): number {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

export function filtersFromParams(params: URLSearchParams): ActivityFilters {
  const date = (k: string) => {
    const v = params.get(k) ?? '';
    return DATE_RE.test(v) ? v : '';
  };
  const limit = positiveInt(params.get('limit'), 20);
  return {
    actor: params.get('actor') ?? '',
    actorName: params.get('actorName') ?? '',
    actions: (params.get('action') ?? '')
      .split(',')
      .map((a) => a.trim().toUpperCase())
      .filter((a) => /^[A-Z_]+$/.test(a)),
    entityType: (params.get('entityType') ?? '').toUpperCase(),
    entityId: params.get('entityId') ?? '',
    from: date('from'),
    to: date('to'),
    page: positiveInt(params.get('page'), 1),
    limit: ACTIVITY_PAGE_SIZES.includes(limit) ? limit : 20,
  };
}

export function paramsFromFilters(f: ActivityFilters): URLSearchParams {
  const p = new URLSearchParams();
  if (f.actor) {
    p.set('actor', f.actor);
    if (f.actorName) p.set('actorName', f.actorName);
  }
  if (f.actions.length) p.set('action', f.actions.join(','));
  if (f.entityType) p.set('entityType', f.entityType);
  if (f.entityId) p.set('entityId', f.entityId);
  if (f.from) p.set('from', f.from);
  if (f.to) p.set('to', f.to);
  if (f.page > 1) p.set('page', String(f.page));
  if (f.limit !== 20) p.set('limit', String(f.limit));
  return p;
}

export function hasActiveFilters(f: ActivityFilters): boolean {
  return !!(f.actor || f.actions.length || f.entityType || f.entityId || f.from || f.to);
}

/** Date-only bounds go to the API as whole local days. */
export function dateBounds(from: string, to: string): { from?: string; to?: string } {
  return {
    from: from ? new Date(`${from}T00:00:00`).toISOString() : undefined,
    to: to ? new Date(`${to}T23:59:59.999`).toISOString() : undefined,
  };
}
