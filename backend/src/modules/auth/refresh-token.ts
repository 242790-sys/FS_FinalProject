import { createHmac, randomBytes, timingSafeEqual } from 'crypto';

export const REFRESH_COOKIE_NAME = 'refresh_token';
export const REFRESH_COOKIE_PATH = '/api/v1/auth';

export interface ParsedRefreshToken {
  userId: string;
  expiresAt: number;
  raw: string;
}

const TOKEN_PATTERN =
  /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.(\d{13})\.([A-Za-z0-9_-]{43})$/i;

/**
 * Refresh token = `<userId>.<expiresAtMs>.<256 random bits, base64url>`.
 * Only an HMAC of the whole string is stored, so the id/expiry cannot be altered.
 */
export function generateRefreshToken(
  userId: string,
  ttlMs: number,
  now = Date.now(),
) {
  const expiresAt = now + ttlMs;
  const token = `${userId}.${expiresAt}.${randomBytes(32).toString('base64url')}`;
  return { token, expiresAt: new Date(expiresAt) };
}

export function parseRefreshToken(value: unknown): ParsedRefreshToken | null {
  if (typeof value !== 'string') return null;
  const match = TOKEN_PATTERN.exec(value);
  if (!match) return null;
  return {
    userId: match[1].toLowerCase(),
    expiresAt: Number(match[2]),
    raw: value,
  };
}

export function hashRefreshToken(token: string, secret: string): string {
  return createHmac('sha256', secret).update(token).digest('hex');
}

export function hashesMatch(a: string, b: string): boolean {
  const ab = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}
