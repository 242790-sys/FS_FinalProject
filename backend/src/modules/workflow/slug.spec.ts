import { baseSlug, SLUG_BASE_MAX, uniqueSlug } from './slug';

describe('publish slug', () => {
  it('derives a slug from the title and never returns empty', () => {
    expect(baseSlug('What keeps a corner shop open?')).toBe(
      'what-keeps-a-corner-shop-open',
    );
    expect(baseSlug('!!!')).toBe('article');
    expect(baseSlug('word '.repeat(100)).length).toBeLessThanOrEqual(
      SLUG_BASE_MAX,
    );
  });

  it('appends the first free numeric suffix', () => {
    expect(uniqueSlug('a', new Set())).toBe('a');
    expect(uniqueSlug('a', new Set(['a']))).toBe('a-2');
    expect(uniqueSlug('a', new Set(['a', 'a-2', 'a-3']))).toBe('a-4');
  });
});
