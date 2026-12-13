import { ChevronDown } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { KNOWN_ACTIVITY_ACTIONS, actionLabel } from '../../lib/activity';
import './ActivityFilters.css';

interface ActionFilterProps {
  options: string[];
  value: string[];
  onChange: (actions: string[]) => void;
}

const GROUPS: { label: string; test: (a: string) => boolean }[] = [
  { label: 'Stories', test: (a) => a.startsWith('ARTICLE_') || a.startsWith('REVIEW_') },
  { label: 'Comments', test: (a) => a.startsWith('COMMENT_') },
  { label: 'Categories & tags', test: (a) => a.startsWith('CATEGORY_') || a.startsWith('TAG_') },
  { label: 'People', test: (a) => a.startsWith('USER_') },
];

function summary(value: string[]): string {
  if (value.length === 0) return 'All actions';
  if (value.length === 1) return actionLabel(value[0]);
  return `${value.length} actions`;
}

/**
 * Multi-select for action codes: a button that opens a panel of grouped checkboxes.
 * Esc or a click outside closes it and returns focus to the button.
 */
export function ActionFilter({ options, value, onChange }: ActionFilterProps) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    panelRef.current?.querySelector<HTMLInputElement>('input')?.focus();
    function onDown(e: MouseEvent) {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
        buttonRef.current?.focus();
      }
    }
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const known = new Set(options);
  const order = (a: string) => {
    const i = (KNOWN_ACTIVITY_ACTIONS as readonly string[]).indexOf(a);
    return i === -1 ? Number.MAX_SAFE_INTEGER : i;
  };
  // Workflow order (started → submitted → … → published) reads better than A–Z.
  const all = [...options, ...value.filter((v) => !known.has(v))].sort(
    (a, b) => order(a) - order(b) || a.localeCompare(b),
  );
  const grouped = GROUPS.map((g) => ({ ...g, items: all.filter(g.test) }));
  const other = all.filter((a) => !GROUPS.some((g) => g.test(a)));
  if (other.length) grouped.push({ label: 'Other', test: () => true, items: other });

  function toggle(action: string, checked: boolean) {
    onChange(checked ? [...value, action] : value.filter((v) => v !== action));
  }

  return (
    <div className="field action-filter" ref={wrapRef}>
      <span className="field-label" id={`${id}-label`}>
        Action
      </span>
      <button
        ref={buttonRef}
        type="button"
        className="input select-button"
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls={`${id}-panel`}
        aria-labelledby={`${id}-label ${id}-value`}
        onClick={() => setOpen((o) => !o)}
      >
        <span id={`${id}-value`}>{summary(value)}</span>
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      {open && (
        <div
          ref={panelRef}
          id={`${id}-panel`}
          className="action-panel"
          role="group"
          aria-label="Choose actions"
          onBlur={(e) => {
            if (!wrapRef.current?.contains(e.relatedTarget as Node | null)) setOpen(false);
          }}
        >
          {grouped
            .filter((g) => g.items.length > 0)
            .map((g) => (
              <fieldset key={g.label} className="action-group">
                <legend>{g.label}</legend>
                {g.items.map((action) => (
                  <label key={action} className="action-option">
                    <input
                      type="checkbox"
                      checked={value.includes(action)}
                      onChange={(e) => toggle(action, e.target.checked)}
                    />
                    <span>{actionLabel(action)}</span>
                  </label>
                ))}
              </fieldset>
            ))}
          <div className="action-panel-footer">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={value.length === 0}
              onClick={() => onChange([])}
            >
              Clear actions
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => {
                setOpen(false);
                buttonRef.current?.focus();
              }}
            >
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
