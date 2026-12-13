import { slugify } from './slugify';

describe('slugify', () => {
  it('lowercases, strips accents and collapses separators', () => {
    expect(slugify('  Café Society: A Review!  ')).toBe(
      'cafe-society-a-review',
    );
    expect(slugify('Rock & Roll')).toBe('rock-and-roll');
    expect(slugify('C++ / C#')).toBe('c-c');
  });

  it('returns "" when nothing usable remains', () => {
    expect(slugify('!!!')).toBe('');
  });

  it('cuts to the max length without a trailing dash', () => {
    expect(slugify('abc def ghi', 4)).toBe('abc');
  });
});
