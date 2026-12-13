import {
  AxiosError,
  AxiosHeaders,
  type AxiosAdapter,
  type InternalAxiosRequestConfig,
} from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeUser } from '../test/utils';
import { api, refreshSession, setSessionHandlers } from './client';
import { getAccessToken, setAccessToken } from './tokenStore';

const user = makeUser('WRITER');

function respond(config: InternalAxiosRequestConfig, status: number, data: unknown) {
  const response = { data, status, statusText: String(status), headers: {}, config };
  if (status >= 400) {
    return Promise.reject(
      new AxiosError(
        `Request failed with status code ${status}`,
        'ERR_BAD_REQUEST',
        config,
        null,
        response,
      ),
    );
  }
  return Promise.resolve(response);
}

function authHeader(config: InternalAxiosRequestConfig): string | undefined {
  return AxiosHeaders.from(config.headers).get('Authorization') as string | undefined;
}

describe('api client refresh-on-401', () => {
  const originalAdapter = api.defaults.adapter;
  let refreshCalls = 0;
  let refreshSucceeds = true;
  const onRefreshed = vi.fn();
  const onSessionExpired = vi.fn();

  const adapter: AxiosAdapter = async (config) => {
    if (config.url === '/auth/refresh') {
      refreshCalls += 1;
      // Let concurrent 401s pile up before the refresh resolves.
      await new Promise((r) => setTimeout(r, 10));
      return refreshSucceeds
        ? respond(config, 200, { accessToken: 'new-token', user })
        : respond(config, 401, { statusCode: 401, message: 'Session expired' });
    }
    if (config.url === '/auth/login') {
      return respond(config, 401, { statusCode: 401, message: 'Email or password is incorrect.' });
    }
    return authHeader(config) === 'Bearer new-token'
      ? respond(config, 200, { ok: config.url })
      : respond(config, 401, { statusCode: 401, message: 'Unauthorized' });
  };

  beforeEach(() => {
    refreshCalls = 0;
    refreshSucceeds = true;
    onRefreshed.mockReset();
    onSessionExpired.mockReset();
    api.defaults.adapter = adapter;
    setAccessToken('old-token');
    setSessionHandlers({ onRefreshed, onSessionExpired });
  });

  afterEach(() => {
    api.defaults.adapter = originalAdapter;
    setAccessToken(null);
    setSessionHandlers({});
  });

  it('attaches the bearer token from memory', async () => {
    setAccessToken('new-token');
    const res = await api.get('/auth/me');
    expect(res.data).toEqual({ ok: '/auth/me' });
    expect(refreshCalls).toBe(0);
  });

  it('refreshes once for concurrent 401s and retries every original request', async () => {
    const results = await Promise.all([api.get('/a'), api.get('/b'), api.get('/c')]);
    expect(results.map((r) => r.data.ok)).toEqual(['/a', '/b', '/c']);
    expect(refreshCalls).toBe(1);
    expect(getAccessToken()).toBe('new-token');
    expect(onRefreshed).toHaveBeenCalledWith(user);
    expect(onSessionExpired).not.toHaveBeenCalled();
  });

  it('gives up after one failed refresh and reports the expired session once', async () => {
    refreshSucceeds = false;
    const results = await Promise.allSettled([api.get('/a'), api.get('/b')]);
    expect(results.every((r) => r.status === 'rejected')).toBe(true);
    expect(refreshCalls).toBe(1);
    expect(onSessionExpired).toHaveBeenCalledTimes(1);
    expect(getAccessToken()).toBeNull();
  });

  it('does not retry the same request twice', async () => {
    // Refresh "works" but the server still rejects the new token.
    api.defaults.adapter = async (config) =>
      config.url === '/auth/refresh'
        ? respond(config, 200, { accessToken: 'still-bad', user })
        : respond(config, 401, {});
    await expect(api.get('/a')).rejects.toBeInstanceOf(AxiosError);
  });

  it('never refreshes for a failed login', async () => {
    await expect(api.post('/auth/login', {}, { skipAuthRefresh: true })).rejects.toBeInstanceOf(
      AxiosError,
    );
    expect(refreshCalls).toBe(0);
  });

  it('shares one in-flight refresh between direct callers (StrictMode bootstrap)', async () => {
    const [a, b] = await Promise.all([refreshSession(), refreshSession()]);
    expect(a.accessToken).toBe('new-token');
    expect(b.user).toEqual(user);
    expect(refreshCalls).toBe(1);
  });
});
