import axios, { type InternalAxiosRequestConfig } from 'axios';
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

async function loadClient(flag: string | undefined) {
  if (flag !== undefined) vi.stubEnv('VITE_WAKE_CHECK', flag);
  vi.resetModules();
  return import('./client');
}

describe('api client with the wake-up check', () => {
  it('is off unless the build switches it on, so development is unchanged', async () => {
    const { wakeGate } = await loadClient(undefined);
    expect(wakeGate).toBeNull();
  });

  it('waits for /health before sending a request, and sends it only once', async () => {
    vi.useFakeTimers();
    try {
      const { api, wakeGate } = await loadClient('true');
      expect(wakeGate).not.toBeNull();

      const ping = vi
        .spyOn(axios, 'get')
        .mockRejectedValueOnce(new Error('504'))
        .mockResolvedValue({ status: 200 });
      const sent: string[] = [];
      api.defaults.adapter = (config: InternalAxiosRequestConfig) => {
        sent.push(`${config.method} ${config.url}`);
        return Promise.resolve({ data: {}, status: 201, statusText: '', headers: {}, config });
      };

      const request = api.post('/articles', { title: 'x' });
      await vi.advanceTimersByTimeAsync(5_000);
      await request;

      expect(ping).toHaveBeenCalledTimes(2);
      expect(ping.mock.calls[0][0]).toBe('/api/v1/health');
      expect(sent).toEqual(['post /articles']);

      // Awake now: the next request goes straight through.
      await api.get('/articles');
      expect(ping).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});
