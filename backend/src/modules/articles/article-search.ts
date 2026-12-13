import { HttpStatus } from '@nestjs/common';
import { ArticleStatus } from '../../common/enums/article-status.enum';
import { AppException } from '../../common/exceptions/app.exception';
import type { ArticleSort, TagMode } from './dto/article-query.dto';

/**
 * Pure building blocks for the public feed, search and facets (FR-08). Everything that ends
 * up in SQL is either a fixed fragment from this file or a bound parameter; user input is
 * never concatenated into a query.
 */

export const SEARCH_MAX_LENGTH = 200;
/** Headline markers: plain text, so the frontend can render highlights without HTML. */
export const HEADLINE_START = '«';
export const HEADLINE_STOP = '»';

/** The tsquery for `q`: `websearch_to_tsquery` never raises on user input ("a" -b, or, …). */
export const TS_QUERY = "websearch_to_tsquery('english', :q)";

/**
 * Normalises a search string: strips control characters (a NUL byte would make Postgres
 * reject the parameter), collapses whitespace, trims and caps the length.
 * Returns `undefined` when nothing searchable is left.
 */
export function normalizeSearchText(
  value: string | null | undefined,
): string | undefined {
  if (typeof value !== 'string') return undefined;
  const cleaned = cleanSearchText(value).slice(0, SEARCH_MAX_LENGTH).trim();
  return cleaned ? cleaned : undefined;
}

/** Control characters → space, whitespace collapsed, trimmed (no length cap). */
export function cleanSearchText(value: string): string {
  return (
    value
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u001f\u007f]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  );
}

/** `relevance` needs a query; without one it falls back to `newest`. */
export function resolveSort(
  sort: ArticleSort | undefined,
  hasQuery: boolean,
): ArticleSort {
  if (!sort) return hasQuery ? 'relevance' : 'newest';
  if (sort === 'relevance' && !hasQuery) return 'newest';
  return sort;
}

export interface SortSpec {
  /** Extra select needed by the order (expression, alias). */
  select?: { expression: string; alias: string };
  order: ReadonlyArray<readonly [string, 'ASC' | 'DESC']>;
}

/** Popularity score for `sort=popular` (likes and comments weigh more than views). */
export const POPULAR_SCORE =
  '(a.view_count + 3 * a.like_count + 2 * a.comment_count)';

/**
 * The only ORDER BY clauses the feed can produce. Every order ends with published_at and id
 * so pages are stable when the primary key ties.
 */
export const SORT_SPECS: Readonly<Record<ArticleSort, SortSpec>> = {
  newest: {
    order: [
      ['a.published_at', 'DESC'],
      ['a.id', 'DESC'],
    ],
  },
  oldest: {
    order: [
      ['a.published_at', 'ASC'],
      ['a.id', 'ASC'],
    ],
  },
  popular: {
    select: { expression: POPULAR_SCORE, alias: 'sort_key' },
    order: [
      ['sort_key', 'DESC'],
      ['a.published_at', 'DESC'],
      ['a.id', 'DESC'],
    ],
  },
  relevance: {
    select: {
      expression: `ts_rank_cd(a.search_vector, ${TS_QUERY})`,
      alias: 'sort_key',
    },
    order: [
      ['sort_key', 'DESC'],
      ['a.published_at', 'DESC'],
      ['a.id', 'DESC'],
    ],
  },
};

/** Looks a sort up in the allow-list; anything else is the default for the query. */
export function sortSpecFor(sort: string | undefined, hasQuery: boolean) {
  const known = (Object.keys(SORT_SPECS) as ArticleSort[]).find(
    (s) => s === sort,
  );
  return SORT_SPECS[resolveSort(known, hasQuery)];
}

const BARE_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A bare date ("2026-12-31") as an upper bound means "through the end of that day". */
export function endBound(value: string): Date {
  const date = new Date(value);
  return BARE_DATE.test(value) ? new Date(date.getTime() + 86_400_000) : date;
}

export function invalidDateRange(): AppException {
  return new AppException(
    HttpStatus.BAD_REQUEST,
    'INVALID_DATE_RANGE',
    'The "from" date must be on or before the "to" date.',
    [{ field: 'from', message: 'Must be on or before "to".' }],
  );
}

/** 400 INVALID_DATE_RANGE when `from` is after `to` (the same day is allowed). */
export function assertDateRange(from?: string, to?: string): void {
  if (!from || !to) return;
  const start = new Date(from);
  const upper = endBound(to);
  const invalid = BARE_DATE.test(to) ? start >= upper : start > upper;
  if (invalid) throw invalidDateRange();
}

export interface ArticleFilters {
  q?: string;
  category?: string;
  tags?: string[];
  tagMode?: TagMode;
  author?: string;
  from?: string;
  to?: string;
}

export interface WhereClause {
  sql: string;
  params: Record<string, unknown>;
}

/**
 * WHERE clauses (alias `a` = articles) for the public result set: PUBLISHED, not deleted,
 * plus the filters. Unknown category or tag slugs simply match nothing.
 */
export function buildArticleFilters(filters: ArticleFilters): WhereClause[] {
  const clauses: WhereClause[] = [
    {
      sql: 'a.status = :published',
      params: { published: ArticleStatus.PUBLISHED },
    },
    { sql: 'a.deleted_at IS NULL', params: {} },
  ];

  const q = normalizeSearchText(filters.q);
  if (q) {
    clauses.push({ sql: `a.search_vector @@ ${TS_QUERY}`, params: { q } });
  }
  if (filters.category) {
    clauses.push({
      sql: 'a.category_id IN (SELECT c.id FROM categories c WHERE c.slug = :category)',
      params: { category: filters.category },
    });
  }
  const tags = [...new Set(filters.tags ?? [])];
  if (tags.length) {
    clauses.push(
      filters.tagMode === 'all'
        ? {
            sql: `(SELECT count(*) FROM article_tags atg JOIN tags t ON t.id = atg.tag_id
                    WHERE atg.article_id = a.id AND t.slug IN (:...tagSlugs)) = :tagCount`,
            params: { tagSlugs: tags, tagCount: tags.length },
          }
        : {
            sql: `EXISTS (SELECT 1 FROM article_tags atg JOIN tags t ON t.id = atg.tag_id
                    WHERE atg.article_id = a.id AND t.slug IN (:...tagSlugs))`,
            params: { tagSlugs: tags },
          },
    );
  }
  if (filters.author) {
    clauses.push({
      sql: 'a.author_id = :author',
      params: { author: filters.author },
    });
  }
  if (filters.from) {
    clauses.push({
      sql: 'a.published_at >= :from',
      params: { from: new Date(filters.from) },
    });
  }
  if (filters.to) {
    clauses.push({
      sql: BARE_DATE.test(filters.to)
        ? 'a.published_at < :to'
        : 'a.published_at <= :to',
      params: { to: endBound(filters.to) },
    });
  }
  return clauses;
}

/** Anything with `andWhere(sql, params)` (a TypeORM SelectQueryBuilder). */
export interface WhereTarget {
  andWhere(sql: string, params?: Record<string, unknown>): unknown;
}

export function applyWhere<T extends WhereTarget>(
  qb: T,
  clauses: WhereClause[],
): T {
  for (const c of clauses) qb.andWhere(c.sql, c.params);
  return qb;
}

/** ts_headline options: short fragment, plain-text markers. */
export const HEADLINE_OPTIONS = `StartSel=${HEADLINE_START}, StopSel=${HEADLINE_STOP}, MaxWords=35, MinWords=15, ShortWord=3, HighlightAll=false`;

/**
 * SQL for one headline over body_text. Any « or » already in the text is swapped for the
 * single guillemets ‹ › first, so the only double guillemets in the output are markers.
 * Positional parameter $2 is the search text.
 */
export const HEADLINE_SQL = `ts_headline('english',
    translate(a.body_text, '${HEADLINE_START}${HEADLINE_STOP}', '‹›'),
    websearch_to_tsquery('english', $2),
    '${HEADLINE_OPTIONS}')`;

/**
 * Final clean-up of a headline: collapses whitespace and drops unbalanced markers so the
 * frontend can split on « » without guarding against broken pairs. Returns null when empty.
 */
export function normalizeHeadline(
  raw: string | null | undefined,
): string | null {
  if (!raw) return null;
  const text = raw.replace(/\s+/g, ' ').trim();
  if (!text) return null;
  const chars = [...text];
  const out: string[] = [];
  let openAt = -1;
  for (const ch of chars) {
    if (ch === HEADLINE_START) {
      if (openAt >= 0) continue; // nested start: drop
      openAt = out.length;
      out.push(ch);
    } else if (ch === HEADLINE_STOP) {
      if (openAt < 0) continue; // stop without start: drop
      openAt = -1;
      out.push(ch);
    } else {
      out.push(ch);
    }
  }
  if (openAt >= 0) out.splice(openAt, 1); // start never closed: drop
  const cleaned = out.join('').replace(/\s+/g, ' ').trim();
  return cleaned ? cleaned : null;
}
