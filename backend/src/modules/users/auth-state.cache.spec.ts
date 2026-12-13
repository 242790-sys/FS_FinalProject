import { Role } from '../../common/enums/role.enum';
import { AuthStateCache } from './auth-state.cache';

describe('AuthStateCache', () => {
  it('expires entries after the TTL (≤ 60 s) and supports invalidation', () => {
    expect(AuthStateCache.TTL_MS).toBeLessThanOrEqual(60_000);
    const cache = new AuthStateCache();
    const state = { role: Role.WRITER, isActive: true };
    cache.set('u1', state, 0);
    expect(cache.get('u1', AuthStateCache.TTL_MS - 1)).toEqual(state);
    expect(cache.get('u1', AuthStateCache.TTL_MS)).toBeUndefined();

    cache.set('u1', state);
    cache.invalidate('u1');
    expect(cache.get('u1')).toBeUndefined();
  });
});
