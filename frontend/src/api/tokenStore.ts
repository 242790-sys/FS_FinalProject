/**
 * The access token lives in memory only (docs/08 §1). It is never written to
 * localStorage or sessionStorage; a page reload restores it via /auth/refresh.
 */
let accessToken: string | null = null;

export function getAccessToken(): string | null {
  return accessToken;
}

export function setAccessToken(token: string | null): void {
  accessToken = token;
}
