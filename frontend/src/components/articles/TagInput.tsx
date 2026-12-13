import { X } from 'lucide-react';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { searchTags } from '../../api/tags';
import { useDebounce } from '../../hooks/useDebounce';
import { normalizeTag } from '../../lib/articles';
import './TagInput.css';

export const MAX_TAGS = 5;

interface TagInputProps {
  value: string[];
  onChange: (tags: string[]) => void;
  label?: string;
  max?: number;
  disabled?: boolean;
  error?: string;
}

/**
 * Tags with autocomplete from `GET /tags?q=` (combobox + listbox).
 * Enter or comma adds; Backspace in an empty field removes the last tag;
 * each chip's remove button also responds to Delete/Backspace.
 */
export function TagInput({
  value,
  onChange,
  label = 'Tags',
  max = MAX_TAGS,
  disabled = false,
  error,
}: TagInputProps) {
  const id = useId();
  const inputId = `${id}-input`;
  const listId = `${id}-list`;
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const inputRef = useRef<HTMLInputElement>(null);
  const chipRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [options, setOptions] = useState<string[]>([]);
  const [notice, setNotice] = useState('');
  const query = useDebounce(normalizeTag(text), 200);
  const full = value.length >= max;

  useEffect(() => {
    if (!query || disabled) return;
    const controller = new AbortController();
    searchTags(query, controller.signal)
      .then((tags) => {
        setOptions(
          tags
            .map((t) => t.name)
            .filter((n) => !value.includes(n))
            .slice(0, 8),
        );
        setActive(-1);
      })
      .catch(() => {
        // Suggestions are a convenience; typing a new tag still works.
        if (!controller.signal.aborted) setOptions([]);
      });
    return () => controller.abort();
  }, [query, value, disabled]);

  const visibleOptions = query ? options : [];
  const expanded = open && visibleOptions.length > 0 && !full;

  function add(raw: string) {
    const tag = normalizeTag(raw);
    if (!tag) return;
    if (value.includes(tag)) {
      setNotice(`"${tag}" is already added.`);
      setText('');
      return;
    }
    if (full) {
      setNotice(`You can add up to ${max} tags. Remove one to add another.`);
      return;
    }
    onChange([...value, tag]);
    setNotice(`Added ${tag}.`);
    setText('');
    setOptions([]);
    setActive(-1);
  }

  function remove(index: number, focusAfter: 'input' | 'chip' = 'input') {
    const tag = value[index];
    onChange(value.filter((_, i) => i !== index));
    setNotice(`Removed ${tag}.`);
    if (focusAfter === 'chip' && value.length > 1) {
      const next = Math.min(index, value.length - 2);
      requestAnimationFrame(() => chipRefs.current[next]?.focus());
    } else {
      inputRef.current?.focus();
    }
  }

  function onInputKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown' && visibleOptions.length) {
      e.preventDefault();
      setOpen(true);
      setActive((i) => (i + 1) % visibleOptions.length);
    } else if (e.key === 'ArrowUp' && visibleOptions.length) {
      e.preventDefault();
      setOpen(true);
      setActive((i) => (i <= 0 ? visibleOptions.length - 1 : i - 1));
    } else if (e.key === 'Enter' || e.key === ',') {
      if (!text.trim() && e.key === 'Enter') return;
      e.preventDefault();
      add(expanded && active >= 0 ? visibleOptions[active] : text);
    } else if (e.key === 'Escape') {
      setOpen(false);
      setActive(-1);
    } else if (e.key === 'Backspace' && text === '' && value.length > 0) {
      e.preventDefault();
      remove(value.length - 1);
    }
  }

  function onChipKey(e: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (e.key === 'Backspace' || e.key === 'Delete') {
      e.preventDefault();
      remove(index, 'chip');
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      chipRefs.current[Math.max(0, index - 1)]?.focus();
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      if (index + 1 < value.length) chipRefs.current[index + 1]?.focus();
      else inputRef.current?.focus();
    }
  }

  const describedBy = [hintId, error ? errorId : null].filter(Boolean).join(' ');

  return (
    <div className="field tag-input">
      <label htmlFor={inputId} className="field-label">
        {label}
      </label>
      <div className={`tag-box${disabled ? ' is-disabled' : ''}${error ? ' is-invalid' : ''}`}>
        {value.length > 0 && (
          <ul className="tag-chips" aria-label="Added tags">
            {value.map((tag, i) => (
              <li key={tag} className="tag-chip">
                <span>{tag}</span>
                {!disabled && (
                  <button
                    ref={(el) => {
                      chipRefs.current[i] = el;
                    }}
                    type="button"
                    className="tag-chip-remove"
                    aria-label={`Remove tag ${tag}`}
                    onClick={() => remove(i)}
                    onKeyDown={(e) => onChipKey(e, i)}
                  >
                    <X size={14} aria-hidden="true" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        {!disabled && (
          <input
            ref={inputRef}
            id={inputId}
            className="tag-text"
            type="text"
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={expanded}
            aria-controls={listId}
            aria-activedescendant={expanded && active >= 0 ? `${listId}-${active}` : undefined}
            aria-describedby={describedBy}
            aria-invalid={error ? true : undefined}
            autoComplete="off"
            placeholder={full ? '' : value.length ? 'Add another' : 'Add a tag'}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setOpen(true);
              setNotice('');
            }}
            onKeyDown={onInputKey}
            onBlur={() => {
              // Let a click on an option land first.
              window.setTimeout(() => setOpen(false), 120);
            }}
            onFocus={() => setOpen(true)}
          />
        )}
        {disabled && value.length === 0 && <span className="muted tag-none">No tags</span>}
        <ul
          id={listId}
          role="listbox"
          aria-label="Tag suggestions"
          className="tag-options"
          hidden={!expanded}
        >
          {expanded &&
            visibleOptions.map((opt, i) => (
              <li
                key={opt}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                className="tag-option"
                onMouseDown={(e) => {
                  e.preventDefault();
                  add(opt);
                }}
              >
                {opt}
              </li>
            ))}
        </ul>
      </div>
      <p className="field-hint" id={hintId}>
        {full
          ? `${max} of ${max} tags added — that's the limit.`
          : `Up to ${max} tags. Press Enter or comma to add. ${value.length} of ${max} used.`}
      </p>
      {error && (
        <p className="field-error" id={errorId}>
          {error}
        </p>
      )}
      <p className="visually-hidden" aria-live="polite">
        {notice}
      </p>
    </div>
  );
}
