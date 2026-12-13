import { createHmac, randomBytes } from 'crypto';

/**
 * Pure rules for counting article views (FR-10, NFR privacy): no IPs are stored, anonymous
 * visitors are identified only by an HMAC of a random cookie value.
 */

export const VISITOR_COOKIE_NAME = 'sid_v';
export const VISITOR_COOKIE_MAX_AGE_MS = 365 * 86_400_000;
/** One counted view per (viewer or visitor, article) per this window. */
export const VIEW_DEDUPE_WINDOW_MS = 30 * 60_000;

/** 128 random bits as 32 lowercase hex chars. */
const TOKEN_PATTERN = /^[0-9a-f]{32}$/;
const BOT_PATTERN = /bot|crawl|spider/i;

/** Label that separates the visitor-key HMAC key from every other use of the secret. */
const VISITOR_KEY_LABEL = 'sonder:article-views:visitor-key:v1';

export function generateVisitorToken(): string {
  return randomBytes(16).toString('hex');
}

/** The cookie value if it looks like one we issued, else null (a new one is issued). */
export function parseVisitorToken(value: unknown): string | null {
  return typeof value === 'string' && TOKEN_PATTERN.test(value) ? value : null;
}

/** Key derived from an app secret with a distinct label, so it is never the secret itself. */
export function deriveVisitorKeySecret(appSecret: string): Buffer {
  return createHmac('sha256', appSecret).update(VISITOR_KEY_LABEL).digest();
}

/** HMAC-SHA256 of the cookie value, hex (64 chars = `article_views.visitor_key`). */
export function hashVisitorToken(token: string, derivedKey: Buffer): string {
  return createHmac('sha256', derivedKey).update(token).digest('hex');
}

/** Obvious crawlers: User-Agent contains bot / crawl(er) / spider (case-insensitive). */
export function isBotUserAgent(userAgent: string | undefined | null): boolean {
  return !!userAgent && BOT_PATTERN.test(userAgent);
}

/**
 * Count a view unless the same viewer/visitor already has a counted view of this article
 * less than 30 minutes ago. `lastViewedAt` is their latest counted view (null if none).
 */
export function shouldCountView(
  lastViewedAt: Date | null,
  now: Date,
  windowMs = VIEW_DEDUPE_WINDOW_MS,
): boolean {
  if (!lastViewedAt) return true;
  return now.getTime() - lastViewedAt.getTime() >= windowMs;
}
