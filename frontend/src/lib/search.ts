import type { ArticleListQuery } from '../api/articles';
import type { FacetQuery } from '../api/search';
import type { SearchSort, TagMode } from '../types';

/** Search page state. Everything lives in the URL query string so results can be shared. */
export interface SearchState {
  /** As typed (not trimmed), so the field doesn't fight the cursor. */
  q: string;
  category: string;
  /** Tag slugs, in the order they were chosen. */
  tags: string[];
  tagMode: TagMode;
  /** Author id. */
  author: string;
  /** YYYY-MM-DD or ''. */
  from: string;
  to: string;
  sort: SearchSort;
  page: number;
}

export const SEARCH_PAGE_SIZE = 10;
export const SEARCH_DEBOUNCE_MS = 300;

export const SORT_LABELS: Record<SearchSort, string> = {
  relevance: 'Relevance',
  newest: 'Newest',
  oldest: 'Oldest',
  popular: 'Popular',
};

const SORTS: readonly SearchSort[] = ['relevance', 'newest', 'oldest', 'popular'];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const DATE_RANGE_MESSAGE =
  'The "From" date is after the "To" date. Pick a start date on or before the end date.';

/** Relevance when there is something to rank by, otherwise newest first. */
export function defaultSort(q: string): SearchSort {
  return q.trim() ? 'relevance' : 'newest';
}

/**
 * New query text, back to page 1. A sort that was only the default follows the new
 * query (Relevance ↔ Newest); a sort the person picked is kept.
 */
export function withQuery(state: SearchState, q: string): SearchState {
  let sort = state.sort;
  if (sort === defaultSort(state.q) || (sort === 'relevance' && !q.trim())) sort = defaultSort(q);
  return { ...state, q, sort, page: 1 };
}

/** Sort options to offer: Relevance only when there is a query. */
export function sortOptions(q: string): SearchSort[] {
  return q.trim() ? [...SORTS] : SORTS.filter((s) => s !== 'relevance');
}

export function isValidDate(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/** Message when both dates are set and the range is backwards, else null. */
export function dateRangeError(from: string, to: string): string | null {
  return from && to && from > to ? DATE_RANGE_MESSAGE : null;
}

export function parseSearchParams(params: URLSearchParams): SearchState {
  const q = params.get('q') ?? '';
  const tags = [
    ...new Set(
      (params.get('tags') ?? '')
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
    ),
  ];
  const rawSort = params.get('sort') as SearchSort | null;
  const sort =
    rawSort && SORTS.includes(rawSort) && (rawSort !== 'relevance' || q.trim())
      ? rawSort
      : defaultSort(q);
  const rawPage = Number(params.get('page'));
  const date = (key: string) => {
    const v = params.get(key) ?? '';
    return isValidDate(v) ? v : '';
  };
  return {
    q,
    category: params.get('category')?.trim() ?? '',
    tags,
    tagMode: params.get('tagMode') === 'all' ? 'all' : 'any',
    author: params.get('author')?.trim() ?? '',
    from: date('from'),
    to: date('to'),
    sort,
    page: Number.isInteger(rawPage) && rawPage > 1 ? rawPage : 1,
  };
}

/** The shortest query string that describes `state` (defaults are left out). */
export function toSearchParams(state: SearchState): URLSearchParams {
  const params = new URLSearchParams();
  if (state.q) params.set('q', state.q);
  if (state.category) params.set('category', state.category);
  if (state.tags.length) params.set('tags', state.tags.join(','));
  if (state.tags.length && state.tagMode === 'all') params.set('tagMode', 'all');
  if (state.author) params.set('author', state.author);
  if (state.from) params.set('from', state.from);
  if (state.to) params.set('to', state.to);
  if (state.sort !== defaultSort(state.q)) params.set('sort', state.sort);
  if (state.page > 1) params.set('page', String(state.page));
  return params;
}

/** `/search?…` for a preset (used by topic pages and the top-bar field). */
export function searchHref(preset: Partial<SearchState> = {}): string {
  const qs = toSearchParams({
    ...EMPTY_SEARCH,
    ...preset,
    sort: preset.sort ?? defaultSort(preset.q ?? ''),
  }).toString();
  return qs ? `/search?${qs}` : '/search';
}

export const EMPTY_SEARCH: SearchState = {
  q: '',
  category: '',
  tags: [],
  tagMode: 'any',
  author: '',
  from: '',
  to: '',
  sort: 'newest',
  page: 1,
};

export function toFacetQuery(state: SearchState): FacetQuery {
  return {
    q: state.q.trim() || undefined,
    category: state.category || undefined,
    tags: state.tags,
    tagMode: state.tagMode,
    author: state.author || undefined,
    from: state.from || undefined,
    to: state.to || undefined,
  };
}

export function toArticleQuery(state: SearchState): ArticleListQuery {
  return {
    ...toFacetQuery(state),
    sort: state.sort,
    page: state.page,
    limit: SEARCH_PAGE_SIZE,
  };
}

export type FilterKind = 'category' | 'tag' | 'author' | 'date';

export interface ActiveFilter {
  kind: FilterKind;
  /** Tag slug for tags; otherwise the kind. Unique within the list. */
  key: string;
  label: string;
}

const shortDate = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'UTC' });

export function formatFilterDate(value: string): string {
  return shortDate.format(new Date(`${value}T00:00:00Z`));
}

/** Filters in effect, for the summary, the "Filters (n)" count and "remove" buttons. */
export function activeFilters(
  state: SearchState,
  names: { category?: string; author?: string; tags?: Record<string, string> } = {},
): ActiveFilter[] {
  const list: ActiveFilter[] = [];
  if (state.category) {
    list.push({
      kind: 'category',
      key: 'category',
      label: `Category: ${names.category ?? humanizeSlug(state.category)}`,
    });
  }
  for (const slug of state.tags) {
    list.push({ kind: 'tag', key: `tag:${slug}`, label: `Tag: ${names.tags?.[slug] ?? slug}` });
  }
  if (state.author) {
    list.push({
      kind: 'author',
      key: 'author',
      label: `Author: ${names.author ?? 'Selected author'}`,
    });
  }
  if (state.from || state.to) {
    const label =
      state.from && state.to
        ? `${formatFilterDate(state.from)} – ${formatFilterDate(state.to)}`
        : state.from
          ? `From ${formatFilterDate(state.from)}`
          : `Until ${formatFilterDate(state.to)}`;
    list.push({ kind: 'date', key: 'date', label: `Published: ${label}` });
  }
  return list;
}

/** State without one filter (always back to page 1). */
export function withoutFilter(state: SearchState, filter: ActiveFilter): SearchState {
  const next = { ...state, page: 1 };
  switch (filter.kind) {
    case 'category':
      return { ...next, category: '' };
    case 'tag':
      return { ...next, tags: state.tags.filter((t) => `tag:${t}` !== filter.key) };
    case 'author':
      return { ...next, author: '' };
    case 'date':
      return { ...next, from: '', to: '' };
  }
}

/** Keeps the query and sort, drops every filter. */
export function withoutFilters(state: SearchState): SearchState {
  return { ...EMPTY_SEARCH, q: state.q, sort: state.sort };
}

export function humanizeSlug(slug: string): string {
  const text = slug.replace(/[-_]+/g, ' ').trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export interface HighlightPart {
  text: string;
  match: boolean;
}

/**
 * Splits a search headline on its « » markers into plain and matched parts.
 * The text is never treated as HTML; stray or unbalanced markers are dropped.
 */
export function parseHighlight(headline: string): HighlightPart[] {
  const parts: HighlightPart[] = [];
  const push = (text: string, match: boolean) => {
    const clean = text.replace(/[«»]/g, '');
    if (!clean) return;
    const last = parts[parts.length - 1];
    if (last && last.match === match) last.text += clean;
    else parts.push({ text: clean, match });
  };
  const re = /«([^«»]*)»/g;
  let index = 0;
  for (let m = re.exec(headline); m; m = re.exec(headline)) {
    push(headline.slice(index, m.index), false);
    push(m[1], true);
    index = m.index + m[0].length;
  }
  push(headline.slice(index), false);
  return parts;
}

/** "134 results for “ai”" / "1 result" */
export function resultCountText(total: number, q: string): string {
  const count = `${total.toLocaleString('en')} ${total === 1 ? 'result' : 'results'}`;
  const query = q.trim();
  return query ? `${count} for “${query}”` : count;
}
