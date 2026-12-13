import { useId, type ReactNode } from 'react';
import type { ButtonVariant } from './Button';
import './UnavailableAction.css';

/**
 * A visible-but-unavailable action. Uses aria-disabled (not `disabled`) so it stays
 * focusable and keyboard users can read why, via a tooltip shown on hover and focus.
 */
export function UnavailableAction({
  children,
  reason,
  icon,
  variant = 'secondary',
  size = 'md',
}: {
  children: ReactNode;
  reason: string;
  icon?: ReactNode;
  variant?: ButtonVariant;
  size?: 'md' | 'sm';
}) {
  const tipId = useId();
  return (
    <span className="tooltip-wrap">
      <button
        type="button"
        className={`btn btn-${variant}${size === 'sm' ? ' btn-sm' : ''} is-unavailable`}
        aria-disabled="true"
        aria-describedby={tipId}
        onClick={(e) => e.preventDefault()}
      >
        {icon}
        {children}
      </button>
      <span role="tooltip" id={tipId} className="tooltip">
        {reason}
      </span>
    </span>
  );
}
