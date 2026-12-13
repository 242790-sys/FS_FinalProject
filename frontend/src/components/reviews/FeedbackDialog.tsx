import { useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import { Button } from '../ui/Button';
import { FormError, TextArea } from '../ui/Field';
import '../ui/ConfirmDialog.css';

export const FEEDBACK_MAX = 5000;
export const FEEDBACK_REQUIRED_MESSAGE = 'Write feedback for the writer before you continue.';

export interface FeedbackDialogProps {
  open: boolean;
  /** Says the action, e.g. "Request changes?" */
  title: string;
  children?: ReactNode;
  /** Repeats the verb, e.g. "Request changes". */
  confirmLabel: string;
  onSubmit: (feedback: string) => void;
  onCancel: () => void;
  busy?: boolean;
  /** Server error for the whole action; stays inline in the dialog. */
  error?: string | null;
}

/**
 * Modal with a required feedback field, used for Request changes and Reject
 * (docs/07 §4.3). Empty feedback is caught here with an inline message; the server
 * checks it again (400 FEEDBACK_REQUIRED).
 */
export function FeedbackDialog(props: FeedbackDialogProps) {
  if (!props.open) return null;
  return <FeedbackDialogPanel {...props} />;
}

function FeedbackDialogPanel({
  title,
  children,
  confirmLabel,
  onSubmit,
  onCancel,
  busy = false,
  error,
}: FeedbackDialogProps) {
  const titleId = useId();
  const bodyId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const [feedback, setFeedback] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);

  useFocusTrap(panelRef, true, {
    onEscape: () => {
      if (!busy) onCancel();
    },
    initialFocus: fieldRef,
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const text = feedback.trim();
    if (!text) {
      setFieldError(FEEDBACK_REQUIRED_MESSAGE);
      fieldRef.current?.focus();
      return;
    }
    onSubmit(text);
  }

  return createPortal(
    <div
      className="dialog-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onCancel();
      }}
    >
      <div
        ref={panelRef}
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={children ? bodyId : undefined}
        tabIndex={-1}
      >
        <h2 id={titleId}>{title}</h2>
        {children && (
          <div id={bodyId} className="dialog-body">
            {children}
          </div>
        )}
        <form onSubmit={submit} noValidate className="feedback-form">
          <TextArea
            ref={fieldRef}
            label="Feedback for the writer"
            rows={5}
            required
            aria-required="true"
            maxLength={FEEDBACK_MAX}
            value={feedback}
            error={fieldError ?? undefined}
            hint="Required. The writer sees this with the decision."
            onChange={(e) => {
              setFeedback(e.target.value);
              if (fieldError && e.target.value.trim()) setFieldError(null);
            }}
          />
          {error && <FormError>{error}</FormError>}
          <div className="dialog-actions">
            <Button onClick={onCancel} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" busy={busy}>
              {confirmLabel}
            </Button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}
