import axios, { AxiosError, type AxiosInstance, type InternalAxiosRequestConfig } from 'axios';
import type { LoginResponse, UserDto } from '../types';
import { getAccessToken, setAccessToken } from './tokenStore';
import { createWakeGate, publishWaking, WAKE_CHECK_ENABLED } from './wake';

declare module 'axios' {
  interface AxiosRequestConfig {
    /** Do not try to refresh the session when this request returns 401. */
    skipAuthRefresh?: boolean;
    /** Internal: set once a request has been retried after a refresh. */
    _retried?: boolean;
  }
}

export const API_BASE_URL: string = import.meta.env.VITE_API_URL || '/api/v1';

export const api: AxiosInstance = axios.create({
  baseURL: API_BASE_URL,
  withCredentials: true,
  headers: { 'Content-Type': 'application/json' },
});

export interface SessionHandlers {
  /** Called after any successful refresh with the user it returned. */
  onRefreshed?: (user: UserDto) => void;
  /** Called when a 401 could not be recovered by refreshing. */
  onSessionExpired?: () => void;
}

let handlers: SessionHandlers = {};

export function setSessionHandlers(next: SessionHandlers): void {
  handlers = next;
}

let refreshPromise: Promise<LoginResponse> | null = null;

/**
 * Exchanges the httpOnly refresh cookie for a new access token.
 * Single-flight: concurrent callers share one request, so a rotating refresh
 * token is only ever used once (this also covers React StrictMode double effects).
 */
export function refreshSession(): Promise<LoginResponse> {
  if (!refreshPromise) {
    refreshPromise = (async () => {
      const res = await api.post<{ accessToken: string; user?: UserDto }>(
        '/auth/refresh',
        undefined,
        { skipAuthRefresh: true },
      );
      setAccessToken(res.data.accessToken);
      // docs/04 lists only { accessToken }; the M1 contract also returns user. Support both.
      const user =
        res.data.user ?? (await api.get<UserDto>('/auth/me', { skipAuthRefresh: true })).data;
      handlers.onRefreshed?.(user);
      return { accessToken: res.data.accessToken, user };
    })().finally(() => {
      refreshPromise = null;
    });
  }
  return refreshPromise;
}

let retryRefresh: Promise<string> | null = null;

/**
 * Refresh triggered by 401s. Shares one refresh between all failing requests and
 * reports an unrecoverable session exactly once.
 */
function refreshForRetry(): Promise<string> {
  if (!retryRefresh) {
    retryRefresh = refreshSession()
      .then((res) => res.accessToken)
      .catch((err: unknown) => {
        setAccessToken(null);
        handlers.onSessionExpired?.();
        throw err;
      })
      .finally(() => {
        retryRefresh = null;
      });
  }
  return retryRefresh;
}

/** Hosted builds only (VITE_WAKE_CHECK=true): wait for a sleeping server before each request. */
export const wakeGate = WAKE_CHECK_ENABLED
  ? createWakeGate({
      ping: async () => {
        // Plain axios, not `api`: the check must not wait for itself.
        await axios.get(`${API_BASE_URL.replace(/\/$/, '')}/health`, { timeout: 40_000 });
      },
      onWakingChange: publishWaking,
    })
  : null;

if (wakeGate) {
  api.interceptors.request.use(async (config) => {
    await wakeGate.ready();
    return config;
  });
  api.interceptors.response.use(
    (response) => {
      wakeGate.noteResponse();
      return response;
    },
    (error: unknown) => {
      // A 4xx came from the API itself; 502-504 come from a proxy in front of a sleeping one.
      const status = (error as AxiosError).response?.status;
      if (status !== undefined && status < 500) wakeGate.noteResponse();
      throw error;
    },
  );
}

api.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  const token = getAccessToken();
  if (token && !config.headers.has('Authorization')) {
    config.headers.set('Authorization', `Bearer ${token}`);
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const original = error.config;
    if (
      error.response?.status !== 401 ||
      !original ||
      original.skipAuthRefresh ||
      original._retried
    ) {
      throw error;
    }

    original._retried = true;
    let token: string;
    try {
      token = await refreshForRetry();
    } catch {
      throw error;
    }
    original.headers.set('Authorization', `Bearer ${token}`);
    return api.request(original);
  },
);
