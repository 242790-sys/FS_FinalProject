import { Search } from 'lucide-react';
import { useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { useSlashShortcut } from '../../hooks/useSlashShortcut';
import { parseSearchParams, toSearchParams, withQuery } from '../../lib/search';
import './SearchField.css';

/**
 * Top-bar pill search (docs/07 §5): "/" focuses it, Esc clears it, Enter goes to
 * /search?q=. On the search page the filters are kept, and an empty query searches with
 * the filters only. The search page has its own field, which owns "/" while it's open.
 */
export function SearchField({
  initialQuery = '',
  globalShortcut = true,
  className,
}: {
  initialQuery?: string;
  globalShortcut?: boolean;
  className?: string;
}) {
  const location = useLocation();
  const onSearchPage = location.pathname === '/search';
  const urlQuery = onSearchPage ? (new URLSearchParams(location.search).get('q') ?? '') : null;

  const [query, setQuery] = useState(urlQuery ?? initialQuery);
  // Follow the search page's query (typing there, back/forward) without an effect.
  const [lastUrlQuery, setLastUrlQuery] = useState(urlQuery);
  if (urlQuery !== lastUrlQuery) {
    setLastUrlQuery(urlQuery);
    if (urlQuery !== null) setQuery(urlQuery);
  }

  const inputRef = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();
  const id = useId();
  useSlashShortcut(inputRef, globalShortcut && !onSearchPage);

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const q = query.trim();
    // Keep the filters that are already applied on the search page; start at page 1.
    const state = onSearchPage
      ? parseSearchParams(new URLSearchParams(location.search))
      : parseSearchParams(new URLSearchParams());
    const qs = toSearchParams(withQuery(state, q)).toString();
    navigate(qs ? `/search?${qs}` : '/search');
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Escape' && query) {
      e.preventDefault();
      setQuery('');
    }
  }

  return (
    <form
      role="search"
      className={['search-field', className].filter(Boolean).join(' ')}
      onSubmit={onSubmit}
    >
      <label htmlFor={id} className="visually-hidden">
        Search Sonder
      </label>
      <Search size={18} aria-hidden="true" className="search-icon" />
      <input
        ref={inputRef}
        id={id}
        type="search"
        placeholder="Search Sonder"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={onKeyDown}
        enterKeyHint="search"
        autoComplete="off"
        aria-keyshortcuts={globalShortcut && !onSearchPage ? '/' : undefined}
      />
    </form>
  );
}
