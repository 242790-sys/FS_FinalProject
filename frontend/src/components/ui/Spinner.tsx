import { useEffect, useState } from 'react';
import './Spinner.css';

interface SpinnerProps {
  size?: number;
  /** Accessible text; pass "" when the surrounding control already says what is happening. */
  label?: string;
}

export function Spinner({ size = 20, label = 'Loading…' }: SpinnerProps) {
  return (
    <span className="spinner-wrap" role={label ? 'status' : undefined}>
      <svg
        className="spinner"
        width={size}
        height={size}
        viewBox="0 0 24 24"
        aria-hidden="true"
        focusable="false"
      >
        <circle cx="12" cy="12" r="9" fill="none" strokeWidth="2.5" className="spinner-track" />
        <path d="M21 12a9 9 0 0 0-9-9" fill="none" strokeWidth="2.5" strokeLinecap="round" />
      </svg>
      {label && <span className="visually-hidden">{label}</span>}
    </span>
  );
}

/** Quiet full-area loading state. Appears only after a short delay to avoid a flash. */
export function PageLoader({
  label = 'Loading…',
  delayMs = 250,
}: {
  label?: string;
  delayMs?: number;
}) {
  const [visible, setVisible] = useState(delayMs === 0);
  useEffect(() => {
    if (delayMs === 0) return;
    const id = window.setTimeout(() => setVisible(true), delayMs);
    return () => window.clearTimeout(id);
  }, [delayMs]);
  return (
    <div className="page-loader" aria-busy="true">
      {visible && <Spinner size={24} label={label} />}
    </div>
  );
}
