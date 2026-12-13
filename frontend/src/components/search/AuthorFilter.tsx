import { X } from 'lucide-react';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { searchAuthors } from '../../api/search';
import { useDebounce } from '../../hooks/useDebounce';
import { plural } from '../../lib/articles';
import { SEARCH_DEBOUNCE_MS } from '../../lib/search';
import type { AuthorOption } from '../../types';

interface AuthorFilterProps {
  /** Selected author id, or ''. */
  value: string;
  /** Display name of the selected author, when known. */
  selectedName?: string;
  onChange: (author: { id: string; name: string } | null) => void;
}

/**
 * Author filter: a combobox that looks names up with `GET /authors?q=` (debounced).
 * Once an author is chosen it shows as a chip with a remove button.
 */
export function AuthorFilter({ value, selectedName, onChange }: AuthorFilterProps) {
  const id = useId();
  const inputId = `${id}-input`;
  const listId = `${id}-list`;
  const inputRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [result, setResult] = useState<{ q: string; options: AuthorOption[] } | null>(null);
  const [notice, setNotice] = useState('');
  const query = useDebounce(text.trim(), SEARCH_DEBOUNCE_MS);

  useEffect(() => {
    if (!query || value) return;
    const controller = new AbortController();
    searchAuthors(query, controller.signal)
      .then((options) => {
        setResult({ q: query, options });
        setActive(-1);
      })
      .catch(() => {
        // Suggestions are a convenience; ignore failures.
        if (!controller.signal.aborted) setResult({ q: query, options: [] });
      });
    return () => controller.abort();
  }, [query, value]);

  const options = query && result?.q === query ? result.options : [];
  const expanded = open && options.length > 0;
  const noMatches = open && !!query && result?.q === query && options.length === 0;

  function choose(option: AuthorOption) {
    onChange({ id: option.id, name: option.name });
    setNotice(`Showing stories by ${option.name}.`);
    setText('');
    setOpen(false);
    setActive(-1);
  }

  function clear() {
    onChange(null);
    setNotice('Author filter removed.');
    requestAnimationFrame(() => inputRef.current?.focus());
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown' && options.length) {
      e.preventDefault();
      setOpen(true);
      setActive((i) => (i + 1) % options.length);
    } else if (e.key === 'ArrowUp' && options.length) {
      e.preventDefault();
      setOpen(true);
      setActive((i) => (i <= 0 ? options.length - 1 : i - 1));
    } else if (e.key === 'Enter') {
      if (expanded && active >= 0) {
        e.preventDefault();
        choose(options[active]);
      }
    } else if (e.key === 'Escape' && expanded) {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      setActive(-1);
    }
  }

  return (
    <div className="field author-filter">
      {value ? (
        <span className="field-label" id={`${id}-label`}>
          Author
        </span>
      ) : (
        <label htmlFor={inputId} className="field-label">
          Author
        </label>
      )}
      {value ? (
        <div className="author-chosen" role="group" aria-labelledby={`${id}-label`}>
          <span className="author-chosen-name">{selectedName ?? 'Selected author'}</span>
          <button
            type="button"
            className="chip-remove"
            aria-label={`Remove author filter${selectedName ? `: ${selectedName}` : ''}`}
            onClick={clear}
          >
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      ) : (
        <div className="author-box">
          <input
            ref={inputRef}
            id={inputId}
            className="input"
            type="text"
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={expanded}
            aria-controls={listId}
            aria-activedescendant={expanded && active >= 0 ? `${listId}-${active}` : undefined}
            autoComplete="off"
            placeholder="Any author"
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setOpen(true);
            }}
            onKeyDown={onKeyDown}
            onFocus={() => setOpen(true)}
            onBlur={() => window.setTimeout(() => setOpen(false), 120)}
          />
          <ul
            id={listId}
            role="listbox"
            aria-label="Matching authors"
            className="author-options"
            hidden={!expanded}
          >
            {expanded &&
              options.map((opt, i) => (
                <li
                  key={opt.id}
                  id={`${listId}-${i}`}
                  role="option"
                  aria-selected={i === active}
                  className="author-option"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    choose(opt);
                  }}
                >
                  <span>{opt.name}</span>
                  <span className="author-option-count">
                    {plural(opt.publishedCount, 'story', 'stories')}
                  </span>
                </li>
              ))}
          </ul>
          {noMatches && <p className="field-hint">No authors match “{query}”.</p>}
        </div>
      )}
      <p className="visually-hidden" aria-live="polite">
        {notice}
      </p>
    </div>
  );
}
