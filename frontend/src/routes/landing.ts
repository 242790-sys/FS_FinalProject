import type { Role } from '../types';

/** Where each role lands after logging in (docs/01 FR-01.6). */
export const ROLE_LANDING: Record<Role, string> = {
  READER: '/',
  WRITER: '/me/stories',
  EDITOR: '/editor/queue',
  ADMIN: '/admin',
};

/**
 * Accepts only same-origin, path-absolute redirects (no `//host`, `/\host`,
 * schemes or auth pages), so `?next=` can't be used as an open redirect.
 */
export function safeNext(next: string | null | undefined): string | null {
  if (!next || typeof next !== 'string') return null;
  if (!next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return null;
  if ([...next].some((ch) => ch.charCodeAt(0) < 32)) return null;
  try {
    const url = new URL(next, window.location.origin);
    if (url.origin !== window.location.origin) return null;
    if (url.pathname === '/login' || url.pathname === '/register') return null;
    return url.pathname + url.search + url.hash;
  } catch {
    return null;
  }
}

export function landingFor(role: Role, next?: string | null): string {
  return safeNext(next) ?? ROLE_LANDING[role];
}

export function loginPath(next: string): string {
  return `/login?next=${encodeURIComponent(next)}`;
}
