import { describe, expect, it } from 'vitest';
import {
  activeFilters,
  dateRangeError,
  defaultSort,
  parseHighlight,
  parseSearchParams,
  resultCountText,
  searchHref,
  sortOptions,
  toSearchParams,
  withoutFilter,
  withoutFilters,
  withQuery,
} from './search';

const parse = (qs: string) => parseSearchParams(new URLSearchParams(qs));

describe('search URL state', () => {
  it('reads every filter from the query string', () => {
    expect(
      parse(
        'q=ai&category=tech&tags=ml,data,ml&tagMode=all&author=u1&from=2026-01-01&to=2026-02-01&sort=popular&page=3',
      ),
    ).toEqual({
      q: 'ai',
      category: 'tech',
      tags: ['ml', 'data'],
      tagMode: 'all',
      author: 'u1',
      from: '2026-01-01',
      to: '2026-02-01',
      sort: 'popular',
      page: 3,
    });
  });

  it('drops bad values and falls back to defaults', () => {
    const s = parse('sort=sideways&page=-2&from=2026-13-40&to=yesterday&tagMode=most');
    expect(s).toMatchObject({ sort: 'newest', page: 1, from: '', to: '', tagMode: 'any' });
  });

  it('defaults to relevance with a query and newest without one', () => {
    expect(defaultSort('ai')).toBe('relevance');
    expect(defaultSort('  ')).toBe('newest');
    expect(parse('q=ai').sort).toBe('relevance');
    expect(parse('').sort).toBe('newest');
    // Relevance needs something to rank by.
    expect(parse('sort=relevance').sort).toBe('newest');
    expect(sortOptions('')).not.toContain('relevance');
    expect(sortOptions('ai')[0]).toBe('relevance');
  });

  it('writes the shortest query string and round-trips', () => {
    const qs = 'q=ai&category=tech&tags=ml%2Cdata&tagMode=all&author=u1&sort=oldest&page=2';
    expect(toSearchParams(parse(qs)).toString()).toBe(qs);
    expect(toSearchParams(parse('q=ai&sort=relevance&page=1')).toString()).toBe('q=ai');
    // tagMode means nothing without tags.
    expect(toSearchParams(parse('tagMode=all')).toString()).toBe('');
  });

  it('lets a default sort follow the query, but keeps a chosen one', () => {
    expect(withQuery(parse(''), 'ai')).toMatchObject({ q: 'ai', sort: 'relevance', page: 1 });
    expect(withQuery(parse('q=ai'), '')).toMatchObject({ sort: 'newest' });
    expect(withQuery(parse('q=ai&sort=popular&page=4'), 'ml')).toMatchObject({
      sort: 'popular',
      page: 1,
    });
  });

  it('builds preset links for topic pages', () => {
    expect(searchHref({ category: 'tech' })).toBe('/search?category=tech');
    expect(searchHref({ tags: ['ml'] })).toBe('/search?tags=ml');
    expect(searchHref()).toBe('/search');
  });
});

describe('filters', () => {
  it('lists active filters with names and removes them one at a time', () => {
    const s = parse('q=ai&category=tech&tags=ml,data&author=u1&from=2026-01-05&page=2');
    const list = activeFilters(s, {
      category: 'Technology',
      author: 'Ada',
      tags: { ml: 'Machine learning' },
    });
    expect(list.map((f) => f.label)).toEqual([
      'Category: Technology',
      'Tag: Machine learning',
      'Tag: data',
      'Author: Ada',
      'Published: From Jan 5, 2026',
    ]);
    const next = withoutFilter(s, list[1]);
    expect(next.tags).toEqual(['data']);
    expect(next.page).toBe(1);
    expect(withoutFilters(s)).toMatchObject({
      q: 'ai',
      category: '',
      tags: [],
      author: '',
      from: '',
    });
  });

  it('flags a backwards date range', () => {
    expect(dateRangeError('2026-03-01', '2026-02-01')).toMatch(/after the "To" date/);
    expect(dateRangeError('2026-02-01', '2026-02-01')).toBeNull();
    expect(dateRangeError('2026-02-01', '')).toBeNull();
  });

  it('describes the result count', () => {
    expect(resultCountText(134, ' ai ')).toBe('134 results for “ai”');
    expect(resultCountText(1, '')).toBe('1 result');
    expect(resultCountText(1200, '')).toBe('1,200 results');
  });
});

describe('parseHighlight', () => {
  it('splits on « » markers', () => {
    expect(parseHighlight('Learning «AI» the «slow» way')).toEqual([
      { text: 'Learning ', match: false },
      { text: 'AI', match: true },
      { text: ' the ', match: false },
      { text: 'slow', match: true },
      { text: ' way', match: false },
    ]);
  });

  it('drops stray markers', () => {
    expect(parseHighlight('a » b «c')).toEqual([{ text: 'a  b c', match: false }]);
    expect(parseHighlight('')).toEqual([]);
  });
});
