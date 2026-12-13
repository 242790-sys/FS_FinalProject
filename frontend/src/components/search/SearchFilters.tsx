import { Check } from 'lucide-react';
import { useId } from 'react';
import {
  dateRangeError,
  defaultSort,
  humanizeSlug,
  sortOptions,
  SORT_LABELS,
  type SearchState,
} from '../../lib/search';
import type { SearchSort } from '../../types';
import { Input, Select } from '../ui/Field';
import { AuthorFilter } from './AuthorFilter';

export interface FacetOption {
  slug: string;
  name: string;
  /** Unknown until facets load. */
  count?: number;
}

interface SearchFiltersProps {
  state: SearchState;
  onChange: (next: SearchState) => void;
  categories: FacetOption[];
  tags: FacetOption[];
  authorName?: string;
  onAuthorPicked: (author: { id: string; name: string }) => void;
}

function withCount(name: string, count?: number): string {
  return count === undefined ? name : `${name} (${count.toLocaleString('en')})`;
}

/**
 * Filter row for /search (docs/07 §4.1): Category, Tags (+ Match all), Author,
 * Date range and Sort. Every change goes straight to the URL via `onChange`.
 */
export function SearchFilters({
  state,
  onChange,
  categories,
  tags,
  authorName,
  onAuthorPicked,
}: SearchFiltersProps) {
  const id = useId();
  const tagsLabelId = `${id}-tags`;
  const dateError = dateRangeError(state.from, state.to);
  const set = (patch: Partial<SearchState>) => onChange({ ...state, ...patch, page: 1 });

  const categoryOptions =
    state.category && !categories.some((c) => c.slug === state.category)
      ? [...categories, { slug: state.category, name: humanizeSlug(state.category) }]
      : categories;
  const tagOptions = [
    ...tags,
    ...state.tags
      .filter((slug) => !tags.some((t) => t.slug === slug))
      .map((slug) => ({ slug, name: slug }) as FacetOption),
  ];

  function toggleTag(slug: string) {
    set({
      tags: state.tags.includes(slug)
        ? state.tags.filter((t) => t !== slug)
        : [...state.tags, slug],
    });
  }

  return (
    <div className="search-filters">
      <div className="search-filter-row">
        <Select
          label="Category"
          value={state.category}
          onChange={(e) => set({ category: e.target.value })}
        >
          <option value="">All categories</option>
          {categoryOptions.map((c) => (
            <option key={c.slug} value={c.slug}>
              {withCount(c.name, c.count)}
            </option>
          ))}
        </Select>

        <AuthorFilter
          value={state.author}
          selectedName={authorName}
          onChange={(author) => {
            if (author) onAuthorPicked(author);
            set({ author: author?.id ?? '' });
          }}
        />

        <Input
          type="date"
          label="From"
          value={state.from}
          max={state.to || undefined}
          onChange={(e) => set({ from: e.target.value })}
          aria-invalid={dateError ? true : undefined}
        />
        <Input
          type="date"
          label="To"
          value={state.to}
          min={state.from || undefined}
          onChange={(e) => set({ to: e.target.value })}
          error={dateError ?? undefined}
        />

        <Select
          label="Sort by"
          value={state.sort}
          onChange={(e) => set({ sort: e.target.value as SearchSort })}
        >
          {sortOptions(state.q).map((s) => (
            <option key={s} value={s}>
              {SORT_LABELS[s]}
              {s === defaultSort(state.q) ? ' (default)' : ''}
            </option>
          ))}
        </Select>
      </div>

      {tagOptions.length > 0 && (
        <div className="search-tags" role="group" aria-labelledby={tagsLabelId}>
          <span className="field-label" id={tagsLabelId}>
            Tags
          </span>
          <ul className="search-tag-list">
            {tagOptions.map((t) => {
              const selected = state.tags.includes(t.slug);
              return (
                <li key={t.slug}>
                  <button
                    type="button"
                    className="filter-chip"
                    aria-pressed={selected}
                    onClick={() => toggleTag(t.slug)}
                  >
                    {selected && <Check size={14} aria-hidden="true" />}
                    <span>{t.name}</span>
                    {t.count !== undefined && (
                      <span className="filter-chip-count">{t.count.toLocaleString('en')}</span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
          {state.tags.length >= 2 && (
            <label className="search-tag-mode">
              <input
                type="checkbox"
                checked={state.tagMode === 'all'}
                onChange={(e) => set({ tagMode: e.target.checked ? 'all' : 'any' })}
              />
              <span>Match all tags</span>
              <span className="muted">
                {state.tagMode === 'all'
                  ? ' — stories must have every selected tag'
                  : ' — off: stories with any selected tag'}
              </span>
            </label>
          )}
        </div>
      )}
    </div>
  );
}
