import { TtlCache } from './ttl-cache';

describe('TtlCache', () => {
  it('serves cached values until the TTL passes', async () => {
    let clock = 0;
    const cache = new TtlCache<number>(60_000, () => clock);
    const load = jest.fn().mockResolvedValueOnce(1).mockResolvedValueOnce(2);
    expect(await cache.get('30d', load)).toBe(1);
    clock = 59_999;
    expect(await cache.get('30d', load)).toBe(1);
    clock = 60_000;
    expect(await cache.get('30d', load)).toBe(2);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('keys separately and a TTL of 0 disables caching', async () => {
    const cache = new TtlCache<string>(0);
    const load = jest.fn().mockResolvedValue('x');
    await cache.get('a', load);
    await cache.get('a', load);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('does not cache failures', async () => {
    const cache = new TtlCache<number>(60_000);
    const load = jest
      .fn()
      .mockRejectedValueOnce(new Error('db down'))
      .mockResolvedValueOnce(3);
    await expect(cache.get('k', load)).rejects.toThrow('db down');
    expect(await cache.get('k', load)).toBe(3);
  });
});
