import { useId, useRef, useState, type FormEvent } from 'react';
import { COMMENT_MAX, commentProblem } from '../../lib/comments';
import { Button } from '../ui/Button';
import { FieldError } from '../ui/Field';
import './Comments.css';

export interface CommentComposerProps {
  label: string;
  submitLabel: string;
  placeholder?: string;
  /** Text to start from, when editing. */
  initialBody?: string;
  /** Resolves to an error message to show, or null on success (the field then clears). */
  onSubmit: (body: string) => Promise<string | null>;
  onCancel?: () => void;
  autoFocus?: boolean;
  /** Visually hide the label (it stays available to assistive tech). */
  hideLabel?: boolean;
}

/** Textarea + live character count (max 2000) + post button. Errors sit under the field. */
export function CommentComposer({
  label,
  submitLabel,
  placeholder,
  initialBody = '',
  onSubmit,
  onCancel,
  autoFocus,
  hideLabel,
}: CommentComposerProps) {
  const id = useId();
  const countId = `${id}-count`;
  const errorId = `${id}-error`;
  const [body, setBody] = useState(initialBody);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);
  const length = body.trim().length;
  const over = length > COMMENT_MAX;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const problem = commentProblem(body);
    if (problem) {
      setError(problem);
      ref.current?.focus();
      return;
    }
    setBusy(true);
    setError(null);
    const result = await onSubmit(body.trim());
    setBusy(false);
    if (result) {
      setError(result);
    } else {
      setBody('');
    }
  }

  return (
    <form className="comment-composer" onSubmit={submit} noValidate>
      <label htmlFor={id} className={hideLabel ? 'visually-hidden' : 'field-label'}>
        {label}
      </label>
      <textarea
        ref={ref}
        id={id}
        className="input textarea comment-input"
        value={body}
        placeholder={placeholder}
        rows={3}
        autoFocus={autoFocus}
        aria-invalid={error ? true : undefined}
        aria-describedby={[countId, error ? errorId : ''].filter(Boolean).join(' ')}
        onChange={(e) => {
          setBody(e.target.value);
          if (error) setError(null);
        }}
      />
      <div className="comment-composer-footer">
        <p id={countId} className="comment-count" data-over={over || undefined}>
          {length.toLocaleString()} / {COMMENT_MAX.toLocaleString()} characters
          {over && ' (too long)'}
        </p>
        <div className="comment-composer-actions">
          {onCancel && (
            <Button size="sm" onClick={onCancel} disabled={busy}>
              Cancel
            </Button>
          )}
          <Button size="sm" variant="primary" type="submit" busy={busy}>
            {submitLabel}
          </Button>
        </div>
      </div>
      {error && <FieldError id={errorId}>{error}</FieldError>}
    </form>
  );
}
