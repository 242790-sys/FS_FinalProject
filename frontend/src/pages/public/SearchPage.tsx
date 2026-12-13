import { Search, SlidersHorizontal, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { listCategories } from '../../api/categories';
import { getErrorCode, getErrorMessage } from '../../api/errors';
import { getSearchFacets, searchArticles } from '../../api/search';
import { getUserProfile } from '../../api/users';
import { FeedItem } from '../../components/articles/FeedItem';
import { RightRailContent } from '../../components/layout/RightRail';
import { Highlight } from '../../components/search/Highlight';
import { SearchFilters, type FacetOption } from '../../components/search/SearchFilters';
import { Button } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/EmptyState';
import { FormError } from '../../components/ui/Field';
import { Pagination } from '../../components/ui/Pagination';
import { PageLoader } from '../../components/ui/Spinner';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { useSlashShortcut } from '../../hooks/useSlashShortcut';
import {
  activeFilters,
  DATE_RANGE_MESSAGE,
  dateRangeError,
  parseSearchParams,
  resultCountText,
  SEARCH_DEBOUNCE_MS,
  SEARCH_PAGE_SIZE,
  toArticleQuery,
  toFacetQuery,
  toSearchParams,
  withoutFilter,
  withoutFilters,
  withQuery,
  type ActiveFilter,
  type SearchState,
} from '../../lib/search';
import type { Category, SearchFacets, SearchResults } from '../../types';
import './SearchPage.css';

const LOAD_FAILED = "Couldn't load results. Check your connection and try again.";

interface Loaded<T> {
  key: string;
  data?: T;
  error?: unknown;
}

/**
 * Runs `load` whenever `key` changes. Changes to the query text wait SEARCH_DEBOUNCE_MS
 * (typing); anything else runs at once. A newer key aborts the older request.
 */
function useSearchRequest<T>(
  key: string | null,
  qOf: (key: string) => string,
  load: (key: string, signal: AbortSignal) => Promise<T>,
): Loaded<T> | null {
  const [loaded, setLoaded] = useState<Loaded<T> | null>(null);
  const lastQ = useRef<string | null>(null);
  const loadRef = useRef(load);
  const qOfRef = useRef(qOf);
  useEffect(() => {
    loadRef.current = load;
    qOfRef.current = qOf;
  });

  useEffect(() => {
    if (key === null) return;
    const controller = new AbortController();
    const q = qOfRef.current(key);
    const typing = lastQ.current !== null && lastQ.current !== q;
    lastQ.current = q;
    const run = () => {
      loadRef
        .current(key, controller.signal)
        .then((data) => {
          if (!controller.signal.aborted) setLoaded({ key, data });
        })
        .catch((error: unknown) => {
          if (!controller.signal.aborted) setLoaded({ key, error });
        });
    };
    const timer = typing ? window.setTimeout(run, SEARCH_DEBOUNCE_MS) : undefined;
    if (!typing) run();
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [key]);

  return loaded;
}

function scrollToTop() {
  try {
    window.scrollTo({ top: 0 });
  } catch {
    // Not available (e.g. tests).
  }
}

/** `/search` (docs/07 §4.1, FR-08). All state lives in the query string. */
export function SearchPage() {
  const [params, setParams] = useSearchParams();
  const state = useMemo(() => parseSearchParams(params), [params]);
  const isMobile = useMediaQuery('(max-width: 767px)');
  const headingRef = useRef<HTMLHeadingElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const filtersButtonRef = useRef<HTMLButtonElement>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [categories, setCategories] = useState<Category[] | null>(null);
  const [authorNames, setAuthorNames] = useState<Record<string, string>>({});
  useSlashShortcut(inputRef);

  function update(next: SearchState, replace = false) {
    setParams(toSearchParams(next), { replace });
  }

  const dateError = dateRangeError(state.from, state.to);

  // ── Results and facets ────────────────────────────────────────────────────
  const resultsKey = dateError ? null : `${JSON.stringify(toArticleQuery(state))}#${attempt}`;
  const facetsKey = dateError ? null : `${JSON.stringify(toFacetQuery(state))}#${attempt}`;
  const qOf = (key: string) =>
    (JSON.parse(key.slice(0, key.lastIndexOf('#'))) as { q?: string }).q ?? '';
  const results = useSearchRequest<SearchResults>(resultsKey, qOf, (key, signal) =>
    searchArticles(JSON.parse(key.slice(0, key.lastIndexOf('#'))), signal),
  );
  const facets = useSearchRequest<SearchFacets>(facetsKey, qOf, (key, signal) =>
    getSearchFacets(JSON.parse(key.slice(0, key.lastIndexOf('#'))), signal),
  );

  useEffect(() => {
    let cancelled = false;
    listCategories()
      .then((c) => !cancelled && setCategories(c))
      .catch(() => !cancelled && setCategories([]));
    return () => {
      cancelled = true;
    };
  }, []);

  const facetData = facets?.data;
  const loading = resultsKey !== null && results?.key !== resultsKey;
  const data = results?.data;
  const error = !loading && results?.key === resultsKey ? results?.error : undefined;

  // ── Names for the selected filters ────────────────────────────────────────
  const authorName =
    authorNames[state.author] ??
    facetData?.authors.find((a) => a.id === state.author)?.name ??
    data?.data.find((a) => a.author.id === state.author)?.author.name;

  useEffect(() => {
    if (!state.author || authorName) return;
    const controller = new AbortController();
    getUserProfile(state.author, controller.signal)
      .then((p) => setAuthorNames((m) => ({ ...m, [p.id]: p.name })))
      .catch(() => undefined);
    return () => controller.abort();
  }, [state.author, authorName]);

  const categoryOptions: FacetOption[] = useMemo(() => {
    const counts = new Map(facetData?.categories.map((c) => [c.slug, c]) ?? []);
    const base: FacetOption[] = categories?.length
      ? categories.map((c) => ({
          slug: c.slug,
          name: c.name,
          count: facetData ? (counts.get(c.slug)?.count ?? 0) : undefined,
        }))
      : (facetData?.categories ?? []);
    return base;
  }, [categories, facetData]);

  const tagOptions: FacetOption[] = facetData?.tags ?? [];
  const tagNames = Object.fromEntries(tagOptions.map((t) => [t.slug, t.name]));
  const categoryName = categoryOptions.find((c) => c.slug === state.category)?.name;
  const filters = activeFilters(state, {
    category: categoryName,
    author: authorName,
    tags: tagNames,
  });

  // ── Actions ───────────────────────────────────────────────────────────────
  function onQueryChange(q: string) {
    // Typing replaces the history entry so Back doesn't step through every letter.
    update(withQuery(state, q), true);
  }

  function onQueryKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Escape' && state.q) {
      e.preventDefault();
      update(withQuery(state, ''), true);
    }
  }

  function goToPage(page: number) {
    update({ ...state, page });
    scrollToTop();
    headingRef.current?.focus();
  }

  function removeFilter(filter: ActiveFilter) {
    update(withoutFilter(state, filter));
  }

  function clearFilters() {
    update(withoutFilters(state));
  }

  // ── Rendering ─────────────────────────────────────────────────────────────
  const q = state.q.trim();
  const heading = dateError
    ? 'Check the dates'
    : data
      ? resultCountText(data.meta.total, q)
      : error
        ? 'Results'
        : 'Searching…';

  const filterControls = (
    <SearchFilters
      state={state}
      onChange={(next) => update(next)}
      categories={categoryOptions}
      tags={tagOptions}
      authorName={authorName}
      onAuthorPicked={(a) => setAuthorNames((m) => ({ ...m, [a.id]: a.name }))}
    />
  );

  let body;
  if (dateError) {
    body = <FormError>{DATE_RANGE_MESSAGE}</FormError>;
  } else if (error) {
    body = (
      <div className="feed-state">
        <FormError>
          {getErrorCode(error) === 'INVALID_DATE_RANGE'
            ? DATE_RANGE_MESSAGE
            : getErrorMessage(error, LOAD_FAILED)}
        </FormError>
        <Button className="retry-button" onClick={() => setAttempt((n) => n + 1)}>
          Try again
        </Button>
      </div>
    );
  } else if (!data) {
    body = <PageLoader label="Searching…" />;
  } else if (data.data.length === 0) {
    body = (
      <EmptyState
        message={
          q
            ? `No stories match “${q}”. Check the spelling or remove a filter.`
            : filters.length
              ? 'No stories match these filters. Remove a filter to see more.'
              : 'No stories have been published yet.'
        }
        action={
          filters.length ? (
            <Button onClick={clearFilters}>Clear filters</Button>
          ) : q ? (
            <Button onClick={() => update(withQuery(state, ''))}>Clear search</Button>
          ) : undefined
        }
      />
    );
  } else {
    body = (
      <>
        <div className="feed-list">
          {data.data.map((a) => (
            <FeedItem
              key={a.id}
              article={a}
              headingLevel={3}
              snippet={a.headline ? <Highlight text={a.headline} /> : undefined}
            />
          ))}
        </div>
        <Pagination
          page={data.meta.page}
          totalPages={data.meta.totalPages}
          total={data.meta.total}
          limit={data.meta.limit || SEARCH_PAGE_SIZE}
          onPageChange={goToPage}
          label="Result pages"
        />
      </>
    );
  }

  return (
    <div className="page search-page">
      <title>{q ? `“${q}” · Search · Sonder` : 'Search · Sonder'}</title>
      <div className="page-header">
        <h1>Search</h1>
      </div>

      <form
        role="search"
        className="search-field search-page-field"
        onSubmit={(e) => e.preventDefault()}
      >
        <label htmlFor="search-page-input" className="visually-hidden">
          Search stories
        </label>
        <Search size={18} aria-hidden="true" className="search-icon" />
        <input
          ref={inputRef}
          id="search-page-input"
          type="search"
          placeholder="Search Sonder"
          value={state.q}
          onChange={(e) => onQueryChange(e.target.value)}
          onKeyDown={onQueryKey}
          enterKeyHint="search"
          autoComplete="off"
          aria-keyshortcuts="/"
        />
      </form>

      {isMobile ? (
        <div className="search-filters-toggle">
          <Button
            ref={filtersButtonRef}
            icon={<SlidersHorizontal size={16} aria-hidden="true" />}
            aria-haspopup="dialog"
            aria-expanded={filtersOpen}
            onClick={() => setFiltersOpen(true)}
          >
            {filters.length ? `Filters (${filters.length})` : 'Filters'}
          </Button>
          {filters.length > 0 && (
            <Button variant="secondary" size="sm" onClick={clearFilters}>
              Clear filters
            </Button>
          )}
          <FiltersDialog
            open={filtersOpen}
            onClose={() => setFiltersOpen(false)}
            resultText={data && !loading ? resultCountText(data.meta.total, q) : undefined}
          >
            {filterControls}
          </FiltersDialog>
        </div>
      ) : (
        <section className="search-filter-section" aria-label="Filters">
          {filterControls}
          {filters.length > 0 && (
            <Button variant="secondary" size="sm" onClick={clearFilters}>
              Clear filters
            </Button>
          )}
        </section>
      )}

      <section
        className="search-results"
        aria-labelledby="search-results-heading"
        aria-busy={loading}
      >
        <h2
          id="search-results-heading"
          ref={headingRef}
          tabIndex={-1}
          className="search-results-heading"
        >
          {heading}
        </h2>
        <p className="visually-hidden" role="status">
          {data && !loading ? resultCountText(data.meta.total, q) : ''}
        </p>
        {body}
      </section>

      <RightRailContent>
        <ActiveFiltersSummary filters={filters} onRemove={removeFilter} onClear={clearFilters} />
      </RightRailContent>
    </div>
  );
}

function ActiveFiltersSummary({
  filters,
  onRemove,
  onClear,
}: {
  filters: ActiveFilter[];
  onRemove: (f: ActiveFilter) => void;
  onClear: () => void;
}) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const keepFocus = (fn: () => void) => {
    fn();
    // The button goes away with the filter; keep focus in the summary.
    headingRef.current?.focus();
  };
  return (
    <section className="rail-section active-filters" aria-labelledby="active-filters-heading">
      <h2 id="active-filters-heading" ref={headingRef} tabIndex={-1}>
        Active filters
      </h2>
      {filters.length === 0 ? (
        <p>No filters. Use the filters above the results to narrow them down.</p>
      ) : (
        <>
          <ul className="active-filter-list">
            {filters.map((f) => (
              <li key={f.key}>
                <span>{f.label}</span>
                <button
                  type="button"
                  className="active-filter-remove"
                  aria-label={`Remove filter ${f.label}`}
                  onClick={() => keepFocus(() => onRemove(f))}
                >
                  <X size={14} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
          <button type="button" className="active-filter-clear" onClick={() => keepFocus(onClear)}>
            Clear all filters
          </button>
        </>
      )}
    </section>
  );
}

/** < 768 px: filters in a focus-trapped panel; Esc or "Show results" closes it. */
function FiltersDialog({
  open,
  onClose,
  resultText,
  children,
}: {
  open: boolean;
  onClose: () => void;
  resultText?: string;
  children: ReactNode;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  useFocusTrap(panelRef, open, { onEscape: onClose });
  if (!open) return null;
  return (
    <div
      className="filters-backdrop"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        ref={panelRef}
        className="filters-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="filters-panel-title"
      >
        <div className="filters-panel-header">
          <h2 id="filters-panel-title">Filters</h2>
          <Button variant="ghost" aria-label="Close filters" onClick={onClose}>
            <X size={20} aria-hidden="true" />
          </Button>
        </div>
        <div className="filters-panel-body">{children}</div>
        <div className="filters-panel-footer">
          <Button variant="primary" onClick={onClose}>
            {resultText ? `Show ${resultText.replace(/ for “.*”$/, '')}` : 'Show results'}
          </Button>
        </div>
      </div>
    </div>
  );
}
