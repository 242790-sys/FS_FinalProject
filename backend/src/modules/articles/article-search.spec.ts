import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { AppException } from '../../common/exceptions/app.exception';
import {
  applyWhere,
  assertDateRange,
  buildArticleFilters,
  endBound,
  HEADLINE_OPTIONS,
  HEADLINE_SQL,
  normalizeHeadline,
  normalizeSearchText,
  resolveSort,
  SORT_SPECS,
  sortSpecFor,
  WhereClause,
} from './article-search';
import { PublicArticlesQueryDto } from './dto/article-query.dto';

function sqlOf(clauses: WhereClause[]): string {
  return clauses.map((c) => c.sql).join(' AND ');
}
function paramsOf(clauses: WhereClause[]): Record<string, unknown> {
  return Object.assign({}, ...clauses.map((c) => c.params)) as Record<
    string,
    unknown
  >;
}

async function parseQuery(query: Record<string, string>) {
  const dto = plainToInstance(PublicArticlesQueryDto, query);
  const errors = await validate(dto, {
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  return { dto, errors };
}

describe('normalizeSearchText', () => {
  it('trims, collapses whitespace and strips control characters', () => {
    expect(normalizeSearchText('  climate \t\n  policy ')).toBe(
      'climate policy',
    );
    expect(normalizeSearchText('a\u0000b')).toBe('a b');
  });

  it('treats empty or blank input as no search', () => {
    expect(normalizeSearchText('')).toBeUndefined();
    expect(normalizeSearchText('   ')).toBeUndefined();
    expect(normalizeSearchText(undefined)).toBeUndefined();
  });

  it('caps the length at 200 characters', () => {
    expect(normalizeSearchText('x'.repeat(500))).toHaveLength(200);
  });
});

describe('sorting', () => {
  it('defaults to relevance with a query and newest without', () => {
    expect(resolveSort(undefined, true)).toBe('relevance');
    expect(resolveSort(undefined, false)).toBe('newest');
    expect(resolveSort('relevance', false)).toBe('newest');
    expect(resolveSort('popular', true)).toBe('popular');
  });

  it('only produces allow-listed ORDER BY clauses, always ending in a tie-breaker', () => {
    for (const spec of Object.values(SORT_SPECS)) {
      const last = spec.order[spec.order.length - 1];
      expect(last[0]).toBe('a.id');
      expect(spec.order.map((o) => o[0])).toContain('a.published_at');
    }
    expect(SORT_SPECS.relevance.select?.expression).toContain('ts_rank_cd(');
    // Unknown values fall back to the default instead of reaching SQL.
    expect(sortSpecFor('title; DROP TABLE users', false)).toBe(
      SORT_SPECS.newest,
    );
    expect(sortSpecFor('__proto__', true)).toBe(SORT_SPECS.relevance);
  });
});

describe('assertDateRange', () => {
  it('accepts open ranges, equal days and from < to', () => {
    expect(() => assertDateRange(undefined, '2026-01-01')).not.toThrow();
    expect(() => assertDateRange('2026-01-01', undefined)).not.toThrow();
    expect(() => assertDateRange('2026-12-05', '2026-12-05')).not.toThrow();
    expect(() =>
      assertDateRange('2026-12-05T10:00:00Z', '2026-12-05'),
    ).not.toThrow();
    expect(() => assertDateRange('2026-01-01', '2026-12-31')).not.toThrow();
  });

  it('rejects from after to with 400 INVALID_DATE_RANGE', () => {
    let error: unknown;
    try {
      assertDateRange('2026-12-06', '2026-12-05');
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(AppException);
    expect((error as AppException).getStatus()).toBe(400);
    expect(JSON.stringify((error as AppException).getResponse())).toContain(
      'INVALID_DATE_RANGE',
    );
    expect(() =>
      assertDateRange('2026-12-05T12:00:00Z', '2026-12-05T11:00:00Z'),
    ).toThrow(AppException);
  });

  it('treats a bare "to" date as the end of that day', () => {
    expect(endBound('2026-12-05').toISOString()).toBe(
      '2026-12-06T00:00:00.000Z',
    );
    expect(endBound('2026-12-05T10:00:00Z').toISOString()).toBe(
      '2026-12-05T10:00:00.000Z',
    );
  });
});

describe('buildArticleFilters', () => {
  it('always restricts to published, live articles', () => {
    const clauses = buildArticleFilters({});
    expect(sqlOf(clauses)).toBe(
      'a.status = :published AND a.deleted_at IS NULL',
    );
    expect(paramsOf(clauses)).toEqual({ published: 'PUBLISHED' });
  });

  it('binds every user value as a parameter, never into the SQL text', () => {
    const evil = "x'); DROP TABLE articles; --";
    const clauses = buildArticleFilters({
      q: evil,
      category: evil,
      tags: [evil],
      author: evil,
    });
    expect(sqlOf(clauses)).not.toContain('DROP');
    expect(sqlOf(clauses)).toContain("websearch_to_tsquery('english', :q)");
    expect(paramsOf(clauses)).toMatchObject({
      q: evil,
      category: evil,
      tagSlugs: [evil],
      author: evil,
    });
  });

  it('ignores an empty search', () => {
    expect(sqlOf(buildArticleFilters({ q: '   ' }))).not.toContain(
      'search_vector',
    );
  });

  it('matches any tag by default and every tag with tagMode=all', () => {
    const any = buildArticleFilters({ tags: ['a', 'b', 'a'] });
    expect(sqlOf(any)).toContain('EXISTS');
    expect(paramsOf(any).tagSlugs).toEqual(['a', 'b']);

    const all = buildArticleFilters({ tags: ['a', 'b', 'a'], tagMode: 'all' });
    expect(sqlOf(all)).toContain('= :tagCount');
    expect(paramsOf(all)).toMatchObject({ tagSlugs: ['a', 'b'], tagCount: 2 });
  });

  it('uses an exclusive end for bare dates and inclusive for timestamps', () => {
    const bare = buildArticleFilters({
      from: '2026-12-01',
      to: '2026-12-31',
    });
    expect(sqlOf(bare)).toContain('a.published_at >= :from');
    expect(sqlOf(bare)).toContain('a.published_at < :to');
    expect((paramsOf(bare).to as Date).toISOString()).toBe(
      '2027-01-01T00:00:00.000Z',
    );
    const exact = buildArticleFilters({ to: '2026-12-31T12:00:00Z' });
    expect(sqlOf(exact)).toContain('a.published_at <= :to');
  });

  it('applyWhere passes each clause with its params', () => {
    const calls: [string, Record<string, unknown> | undefined][] = [];
    const target = {
      andWhere(sql: string, params?: Record<string, unknown>) {
        calls.push([sql, params]);
        return target;
      },
    };
    applyWhere(target, buildArticleFilters({ author: 'id-1' }));
    expect(calls).toHaveLength(3);
    expect(calls[2]).toEqual(['a.author_id = :author', { author: 'id-1' }]);
  });
});

describe('headlines', () => {
  it('uses plain-text guillemet markers and the agreed fragment size', () => {
    expect(HEADLINE_OPTIONS).toContain('StartSel=«');
    expect(HEADLINE_OPTIONS).toContain('StopSel=»');
    expect(HEADLINE_OPTIONS).toContain('MaxWords=35');
    expect(HEADLINE_OPTIONS).toContain('MinWords=15');
    expect(HEADLINE_OPTIONS).not.toMatch(/<|>/);
    // Guillemets already in the text are swapped out before highlighting.
    expect(HEADLINE_SQL).toContain("translate(a.body_text, '«»', '‹›')");
  });

  it('keeps balanced markers and drops broken ones', () => {
    expect(normalizeHeadline('the «climate» deal')).toBe('the «climate» deal');
    expect(normalizeHeadline('a » stray « start')).toBe('a stray start');
    expect(normalizeHeadline('«a «b» c')).toBe('«a b» c');
    expect(normalizeHeadline('open «never closed')).toBe('open never closed');
  });

  it('leaves HTML-looking text as plain text and maps empty to null', () => {
    expect(normalizeHeadline('<script>x</script> «y»')).toBe(
      '<script>x</script> «y»',
    );
    expect(normalizeHeadline('   ')).toBeNull();
    expect(normalizeHeadline(null)).toBeNull();
  });
});

describe('PublicArticlesQueryDto', () => {
  it('accepts a full filter set', async () => {
    const { dto, errors } = await parseQuery({
      q: '  "climate deal" -coal ',
      category: 'Politics',
      tags: 'Energy, policy,energy',
      tagMode: 'ALL',
      author: '00000000-0000-4000-8000-000000000000',
      from: '2026-01-01',
      to: '2026-12-31',
      sort: 'Relevance',
      page: '2',
      limit: '5',
    });
    expect(errors).toHaveLength(0);
    expect(dto).toMatchObject({
      q: '"climate deal" -coal',
      category: 'politics',
      tags: ['energy', 'policy'],
      tagMode: 'all',
      sort: 'relevance',
      page: 2,
      limit: 5,
    });
  });

  it('rejects bad values', async () => {
    const cases: Record<string, string>[] = [
      { sort: 'title' },
      { tagMode: 'some' },
      { q: 'x'.repeat(201) },
      { tags: Array.from({ length: 11 }, (_, i) => `t${i}`).join(',') },
      { from: '2026-02-30' },
      { to: 'tomorrow' },
      { category: 'bad slug!' },
      { author: 'nope' },
      { orderBy: 'id' },
    ];
    for (const c of cases) {
      const { errors } = await parseQuery(c);
      expect({ c, n: errors.length }).toEqual({ c, n: 1 });
    }
  });

  it('treats empty parameters as not given', async () => {
    const { dto, errors } = await parseQuery({
      q: '',
      category: '',
      from: '',
      to: '',
      author: '',
    });
    expect(errors).toHaveLength(0);
    expect(dto.category).toBeUndefined();
    expect(dto.from).toBeUndefined();
    expect(normalizeSearchText(dto.q)).toBeUndefined();
  });
});
