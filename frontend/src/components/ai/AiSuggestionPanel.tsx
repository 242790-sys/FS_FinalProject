import { Check, Plus, Sparkles } from 'lucide-react';
import { useEffect, useId, useRef, useState, type RefObject } from 'react';
import { Link } from 'react-router';
import { recordSuggestionUse, suggestForArticle } from '../../api/ai';
import { getErrorCode, getErrorMessage, getStatus } from '../../api/errors';
import {
  acceptancePayload,
  AI_NOTE,
  AI_UNAVAILABLE_MESSAGE,
  AI_UNMAPPED_MESSAGE,
  guessName,
  hasTag,
  percent,
  suggestBlocker,
} from '../../lib/ai';
import type { AiAcceptanceInput, AiCategoryGuess, AiSuggestion } from '../../types';
import { Button } from '../ui/Button';
import './AiSuggestionPanel.css';

/** Wait this long after a save before recording what was used (several saves → one PATCH). */
export const ACCEPTANCE_DEBOUNCE_MS = 1000;

type PanelState =
  | { kind: 'idle'; message?: string }
  | { kind: 'saving' }
  | { kind: 'loading' }
  | { kind: 'result'; suggestion: AiSuggestion }
  | { kind: 'unavailable' }
  | { kind: 'error'; message: string };

interface Tracking {
  suggestion: AiSuggestion;
  usedCategory: boolean;
  usedTags: string[];
}

interface Pending {
  id: string;
  key: string;
  payload: AiAcceptanceInput;
}

/** Sends the queued acceptance record, if any. Best-effort: failures are retried after the next save. */
function flushPending(pending: RefObject<Pending | null>, sent: RefObject<Map<string, string>>) {
  const p = pending.current;
  if (!p) return;
  pending.current = null;
  sent.current.set(p.id, p.key);
  recordSuggestionUse(p.id, p.payload).catch(() => {
    if (sent.current.get(p.id) === p.key) sent.current.delete(p.id);
  });
}

export interface AiSuggestionPanelProps {
  /** Null until the draft has been saved once. */
  articleId: string | null;
  title: string;
  bodyHtml: string;
  /** Current (unsaved) form values. */
  categoryId: string;
  tags: string[];
  maxTags: number;
  readOnly: boolean;
  /**
   * The story as last saved. Every new object (a save, a submit) records what the writer
   * kept from the suggestion.
   */
  saved: { category: { id: string } | null; tags: { name: string; slug: string }[] } | null;
  /** Saves the draft if it is new or has unsaved changes; resolves with its id, or null. */
  ensureSaved: () => Promise<string | null>;
  onUseCategory: (categoryId: string) => void;
  onAddTag: (tag: string) => void;
}

/**
 * Writer's AI suggestion panel (docs/07 §4.2, docs/06 §5). Nothing is applied without a
 * click, and the writer can always pick any category or tag themselves.
 */
export function AiSuggestionPanel({
  articleId,
  title,
  bodyHtml,
  categoryId,
  tags,
  maxTags,
  readOnly,
  saved,
  ensureSaved,
  onUseCategory,
  onAddTag,
}: AiSuggestionPanelProps) {
  const id = useId();
  const blockerId = `${id}-blocker`;
  const unmappedId = `${id}-unmapped`;
  const tagsFullId = `${id}-tags-full`;
  const [state, setState] = useState<PanelState>({ kind: 'idle' });
  const [announce, setAnnounce] = useState('');

  const [tracking, setTracking] = useState<Tracking | null>(null);
  const pending = useRef<Pending | null>(null);
  const sent = useRef(new Map<string, string>());
  const seenSaved = useRef(saved);

  // After each save, queue a record of what the writer kept; send it a moment later so a
  // burst of saves makes one request. Best-effort: it never blocks or delays saving.
  useEffect(() => {
    if (saved !== seenSaved.current) {
      seenSaved.current = saved;
      if (saved && tracking && (tracking.usedCategory || tracking.usedTags.length > 0)) {
        const payload = acceptancePayload(
          tracking.suggestion,
          { category: tracking.usedCategory, tags: tracking.usedTags },
          {
            categoryId: saved.category?.id ?? null,
            tags: saved.tags.flatMap((x) => [x.name, x.slug]),
          },
        );
        const key = JSON.stringify(payload);
        pending.current =
          sent.current.get(tracking.suggestion.id) === key
            ? null
            : { id: tracking.suggestion.id, key, payload };
      }
    }
    if (!pending.current) return;
    const timer = window.setTimeout(() => flushPending(pending, sent), ACCEPTANCE_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [saved, tracking]);

  // Leaving the editor (or submitting, which navigates away) sends anything still queued.
  useEffect(() => () => flushPending(pending, sent), []);

  const blocker = suggestBlocker(title, bodyHtml);
  const busy = state.kind === 'saving' || state.kind === 'loading';

  async function suggest() {
    if (blocker || busy) return;
    setAnnounce('');
    setState({ kind: 'saving' });
    const storyId = await ensureSaved();
    if (!storyId) {
      setState({
        kind: 'idle',
        message: "Your draft couldn't be saved, so there's nothing to suggest from yet.",
      });
      return;
    }
    setState({ kind: 'loading' });
    try {
      const suggestion = await suggestForArticle(storyId);
      // A new suggestion replaces the old one; send what was queued for the old one first.
      flushPending(pending, sent);
      setTracking({ suggestion, usedCategory: false, usedTags: [] });
      setState({ kind: 'result', suggestion });
      setAnnounce('Suggestions are ready.');
    } catch (err) {
      const status = getStatus(err);
      if (status === 503 || getErrorCode(err) === 'AI_UNAVAILABLE' || status === undefined) {
        setState({ kind: 'unavailable' });
      } else {
        setState({
          kind: 'error',
          message: getErrorMessage(err, "Couldn't get suggestions. Try again in a moment."),
        });
      }
    }
  }

  function applyCategory(guess: AiCategoryGuess) {
    if (!guess.categoryId || readOnly) return;
    onUseCategory(guess.categoryId);
    setTracking((t) =>
      t && !t.usedCategory && t.suggestion.category?.categoryId === guess.categoryId
        ? { ...t, usedCategory: true }
        : t,
    );
    setAnnounce(`Category set to ${guessName(guess)}.`);
  }

  function addTag(tag: string) {
    if (readOnly || hasTag(tags, tag) || tags.length >= maxTags) return;
    onAddTag(tag);
    setTracking((t) =>
      t && !t.usedTags.includes(tag) ? { ...t, usedTags: [...t.usedTags, tag] } : t,
    );
    setAnnounce(`Added tag ${tag}.`);
  }

  function categoryButton(guess: AiCategoryGuess) {
    const label = `${guessName(guess)} (${percent(guess.confidence)})`;
    if (!guess.categoryId || readOnly) {
      return (
        <button
          type="button"
          className="ai-text-button"
          disabled
          aria-describedby={!guess.categoryId ? unmappedId : undefined}
        >
          {label}
        </button>
      );
    }
    const selected = guess.categoryId === categoryId;
    return (
      <button
        type="button"
        className="ai-text-button"
        aria-pressed={selected}
        aria-label={selected ? `${label}, selected` : `Use ${label}`}
        onClick={() => applyCategory(guess)}
      >
        {label}
      </button>
    );
  }

  function renderResult(s: AiSuggestion) {
    const top = s.category;
    const confident = !!top && !s.lowConfidence;
    const closest = [top, ...s.alternatives].filter((g): g is AiCategoryGuess => !!g).slice(0, 2);
    const shown = confident ? [top, ...s.alternatives] : closest;
    const anyUnmapped = shown.some((g) => g && !g.categoryId);
    const tagsFull = tags.length >= maxTags;
    const related = s.related ?? [];

    return (
      <div className="ai-result">
        {confident && top ? (
          <div className="ai-category">
            <p className="ai-category-line">
              Suggested category: <strong>{guessName(top)}</strong> ({percent(top.confidence)})
            </p>
            {top.categoryId && top.categoryId === categoryId ? (
              <p className="ai-in-use">
                <Check size={16} aria-hidden="true" />
                In use
              </p>
            ) : (
              <Button
                size="sm"
                disabled={!top.categoryId}
                aria-describedby={!top.categoryId ? unmappedId : undefined}
                aria-label={`Use ${guessName(top)} as the category`}
                onClick={() => applyCategory(top)}
              >
                Use
              </Button>
            )}
          </div>
        ) : closest.length > 0 ? (
          <p className="ai-low">
            No confident suggestion. Closest:{' '}
            {closest.map((g, i) => (
              <span key={g.label}>
                {i > 0 && ', '}
                {categoryButton(g)}
              </span>
            ))}
            .
          </p>
        ) : (
          <p className="ai-low">No category suggestion for this story.</p>
        )}

        {confident && s.alternatives.length > 0 && (
          <p className="ai-alternatives">
            Other options:{' '}
            {s.alternatives.map((g, i) => (
              <span key={g.label}>
                {i > 0 && ', '}
                {categoryButton(g)}
              </span>
            ))}
          </p>
        )}

        {anyUnmapped && (
          <p className="ai-help" id={unmappedId}>
            {AI_UNMAPPED_MESSAGE}
          </p>
        )}

        {s.tags.length > 0 && (
          <div className="ai-tags">
            <h3 className="ai-subheading">Suggested tags</h3>
            <ul className="ai-chips" aria-label="Suggested tags">
              {s.tags.map((tag) => {
                const added = hasTag(tags, tag);
                return (
                  <li key={tag} className={`ai-chip${added ? ' is-added' : ''}`}>
                    <span>{tag}</span>
                    {added ? (
                      <span className="ai-chip-state">
                        <Check size={14} aria-hidden="true" />
                        <span className="visually-hidden">(added)</span>
                      </span>
                    ) : (
                      <button
                        type="button"
                        className="ai-chip-add"
                        aria-label={`Add tag ${tag}`}
                        disabled={tagsFull || readOnly}
                        aria-describedby={tagsFull ? tagsFullId : undefined}
                        onClick={() => addTag(tag)}
                      >
                        <Plus size={14} aria-hidden="true" />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
            {tagsFull && s.tags.some((t) => !hasTag(tags, t)) && (
              <p className="ai-help" id={tagsFullId}>
                You have {maxTags} tags, the most a story can have. Remove one to add a suggested
                tag.
              </p>
            )}
          </div>
        )}

        {related.length > 0 && (
          <div className="ai-related">
            <h3 className="ai-subheading">Similar published stories</h3>
            <ul>
              {related.map((r) => (
                <li key={r.id}>
                  <Link to={`/article/${r.slug}`} target="_blank" rel="noopener">
                    {r.title}
                    <span className="visually-hidden"> (opens in a new tab)</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}

        <Button size="sm" className="ai-dismiss" onClick={() => setState({ kind: 'idle' })}>
          Dismiss
        </Button>
      </div>
    );
  }

  return (
    <section className="rail-section ai-panel" aria-labelledby={`${id}-heading`}>
      <h2 id={`${id}-heading`}>
        <Sparkles size={16} aria-hidden="true" className="title-icon" />
        AI suggestions
      </h2>

      {readOnly ? (
        <p>Suggestions are available while you can edit the story.</p>
      ) : state.kind === 'result' ? (
        renderResult(state.suggestion)
      ) : (
        <>
          <Button
            size="sm"
            busy={busy}
            disabled={!!blocker}
            aria-describedby={blocker ? blockerId : undefined}
            onClick={() => void suggest()}
          >
            {state.kind === 'saving'
              ? 'Saving draft…'
              : state.kind === 'loading'
                ? 'Suggesting…'
                : 'Suggest category & tags'}
          </Button>
          {blocker && (
            <p className="ai-help" id={blockerId}>
              {blocker}
            </p>
          )}
          {!blocker && !articleId && state.kind === 'idle' && (
            <p className="ai-help">Your draft is saved first.</p>
          )}
          {state.kind === 'idle' && state.message && <p className="ai-help">{state.message}</p>}
          {state.kind === 'unavailable' && <p className="ai-notice">{AI_UNAVAILABLE_MESSAGE}</p>}
          {state.kind === 'error' && <p className="ai-notice">{state.message}</p>}
        </>
      )}

      <p className="ai-note">{AI_NOTE}</p>
      <p className="visually-hidden" role="status" aria-live="polite">
        {announce}
      </p>
    </section>
  );
}
