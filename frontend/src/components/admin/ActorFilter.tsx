import { X } from 'lucide-react';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { listUsers } from '../../api/admin';
import { useDebounce } from '../../hooks/useDebounce';
import { ROLE_LABELS, type UserDto } from '../../types';
import './ActivityFilters.css';

interface ActorFilterProps {
  /** Selected user id, or ''. */
  value: string;
  selectedName?: string;
  onChange: (actor: { id: string; name: string } | null) => void;
}

/** Actor filter for the activity log: a combobox over `GET /admin/users?search=`. */
export function ActorFilter({ value, selectedName, onChange }: ActorFilterProps) {
  const id = useId();
  const inputId = `${id}-input`;
  const listId = `${id}-list`;
  const inputRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [result, setResult] = useState<{ q: string; options: UserDto[] } | null>(null);
  const query = useDebounce(text.trim(), 250);

  useEffect(() => {
    if (!query || value) return;
    let cancelled = false;
    listUsers({ search: query, page: 1, limit: 8 })
      .then((res) => {
        if (cancelled) return;
        setResult({ q: query, options: res.data });
        setActive(-1);
      })
      .catch(() => {
        if (!cancelled) setResult({ q: query, options: [] });
      });
    return () => {
      cancelled = true;
    };
  }, [query, value]);

  const options = query && result?.q === query ? result.options : [];
  const expanded = open && options.length > 0;
  const noMatches = open && !!query && result?.q === query && options.length === 0;

  function choose(option: UserDto) {
    onChange({ id: option.id, name: option.name });
    setText('');
    setOpen(false);
    setActive(-1);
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
    } else if (e.key === 'Enter' && expanded && active >= 0) {
      e.preventDefault();
      choose(options[active]);
    } else if (e.key === 'Escape' && expanded) {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      setActive(-1);
    }
  }

  if (value) {
    return (
      <div className="field">
        <span className="field-label" id={`${id}-label`}>
          Actor
        </span>
        <div className="actor-chip" role="group" aria-labelledby={`${id}-label`}>
          <span className="actor-chip-name">{selectedName || 'Selected person'}</span>
          <button
            type="button"
            className="actor-chip-remove"
            aria-label={`Remove actor filter${selectedName ? `: ${selectedName}` : ''}`}
            onClick={() => {
              onChange(null);
              requestAnimationFrame(() => inputRef.current?.focus());
            }}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="field">
      <label htmlFor={inputId} className="field-label">
        Actor
      </label>
      <div className="combo-box">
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
          placeholder="Anyone"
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
          aria-label="Matching people"
          className="combo-options"
          hidden={!expanded}
        >
          {expanded &&
            options.map((opt, i) => (
              <li
                key={opt.id}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                className="combo-option"
                onMouseDown={(e) => {
                  e.preventDefault();
                  choose(opt);
                }}
              >
                <span>{opt.name}</span>
                <span className="combo-option-sub">{ROLE_LABELS[opt.role]}</span>
              </li>
            ))}
        </ul>
        {noMatches && <p className="field-hint">No one matches “{query}”.</p>}
      </div>
    </div>
  );
}
