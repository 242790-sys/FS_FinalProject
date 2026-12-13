import { AppException } from '../../common/exceptions/app.exception';
import {
  MAX_TAGS_PER_ARTICLE,
  normalizeTag,
  normalizeTagList,
} from './tag-normalize';

describe('normalizeTag', () => {
  it('trims, collapses whitespace, keeps the display name and lowercases the slug', () => {
    expect(normalizeTag('  Machine   Learning ')).toEqual({
      name: 'Machine Learning',
      slug: 'machine-learning',
    });
  });

  it('drops a leading # and accents in the slug only', () => {
    expect(normalizeTag('#Café')).toEqual({ name: 'Café', slug: 'cafe' });
  });

  it('returns null for empty or symbol-only tags', () => {
    expect(normalizeTag('   ')).toBeNull();
    expect(normalizeTag('!!!')).toBeNull();
  });

  it('limits the name to 40 characters', () => {
    const tag = normalizeTag('x'.repeat(60));
    expect(tag?.name).toHaveLength(40);
    expect(tag?.slug).toHaveLength(40);
  });
});

describe('normalizeTagList', () => {
  it('de-duplicates by slug, first spelling wins', () => {
    expect(normalizeTagList(['AI', 'ai', ' Ai ', 'Data'])).toEqual([
      { name: 'AI', slug: 'ai' },
      { name: 'Data', slug: 'data' },
    ]);
  });

  it(`allows ${MAX_TAGS_PER_ARTICLE} distinct tags`, () => {
    expect(normalizeTagList(['a', 'b', 'c', 'd', 'e', 'E'])).toHaveLength(5);
  });

  it('throws TOO_MANY_TAGS above the limit', () => {
    try {
      normalizeTagList(['a', 'b', 'c', 'd', 'e', 'f']);
      fail('expected an exception');
    } catch (error) {
      expect(error).toBeInstanceOf(AppException);
      const e = error as AppException;
      expect(e.getStatus()).toBe(400);
      expect(e.getResponse()).toMatchObject({ error: 'TOO_MANY_TAGS' });
    }
  });

  it('throws VALIDATION_ERROR for an unusable tag', () => {
    expect(() => normalizeTagList(['ok', '***'])).toThrow(AppException);
  });
});
