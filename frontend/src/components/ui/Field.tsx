import { AlertCircle } from 'lucide-react';
import { useId, type ComponentPropsWithRef, type ReactNode } from 'react';
import './Field.css';

interface FieldBase {
  label: string;
  /** Visually hide the label (it stays available to assistive tech). */
  hideLabel?: boolean;
  hint?: ReactNode;
  error?: string;
}

function useFieldIds(id: string | undefined, hint: unknown, error: unknown) {
  const generated = useId();
  const fieldId = id ?? generated;
  const hintId = hint ? `${fieldId}-hint` : undefined;
  const errorId = error ? `${fieldId}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined;
  return { fieldId, hintId, errorId, describedBy };
}

export function FieldError({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <p className="field-error" id={id}>
      <AlertCircle size={16} aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}

function Wrapper({
  fieldId,
  label,
  hideLabel,
  hint,
  hintId,
  error,
  errorId,
  children,
}: FieldBase & {
  fieldId: string;
  hintId?: string;
  errorId?: string;
  children: ReactNode;
}) {
  return (
    <div className="field">
      <label htmlFor={fieldId} className={hideLabel ? 'visually-hidden' : 'field-label'}>
        {label}
      </label>
      {children}
      {hint && (
        <p className="field-hint" id={hintId}>
          {hint}
        </p>
      )}
      {error && <FieldError id={errorId}>{error}</FieldError>}
    </div>
  );
}

export type InputProps = FieldBase & ComponentPropsWithRef<'input'>;

export function Input({ label, hideLabel, hint, error, id, className, ...rest }: InputProps) {
  const ids = useFieldIds(id, hint, error);
  return (
    <Wrapper {...ids} label={label} hideLabel={hideLabel} hint={hint} error={error}>
      <input
        id={ids.fieldId}
        className={['input', className].filter(Boolean).join(' ')}
        aria-invalid={error ? true : undefined}
        aria-describedby={ids.describedBy}
        {...rest}
      />
    </Wrapper>
  );
}

export type TextAreaProps = FieldBase & ComponentPropsWithRef<'textarea'>;

export function TextArea({ label, hideLabel, hint, error, id, className, ...rest }: TextAreaProps) {
  const ids = useFieldIds(id, hint, error);
  return (
    <Wrapper {...ids} label={label} hideLabel={hideLabel} hint={hint} error={error}>
      <textarea
        id={ids.fieldId}
        className={['input', 'textarea', className].filter(Boolean).join(' ')}
        aria-invalid={error ? true : undefined}
        aria-describedby={ids.describedBy}
        {...rest}
      />
    </Wrapper>
  );
}

export type SelectProps = FieldBase & ComponentPropsWithRef<'select'>;

export function Select({
  label,
  hideLabel,
  hint,
  error,
  id,
  className,
  children,
  ...rest
}: SelectProps) {
  const ids = useFieldIds(id, hint, error);
  return (
    <Wrapper {...ids} label={label} hideLabel={hideLabel} hint={hint} error={error}>
      <select
        id={ids.fieldId}
        className={['input', 'select', className].filter(Boolean).join(' ')}
        aria-invalid={error ? true : undefined}
        aria-describedby={ids.describedBy}
        {...rest}
      >
        {children}
      </select>
    </Wrapper>
  );
}

/** Inline error summary for a whole form or action (role="alert", text + icon). */
export function FormError({ children }: { children: ReactNode }) {
  return (
    <div className="form-error" role="alert">
      <AlertCircle size={18} aria-hidden="true" />
      <span>{children}</span>
    </div>
  );
}
