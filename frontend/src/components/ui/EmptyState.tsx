import type { ReactNode } from 'react';
import './EmptyState.css';

/** One sentence + one action; no illustrations (docs/07 §5). */
export function EmptyState({ message, action }: { message: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty-state">
      <p>{message}</p>
      {action}
    </div>
  );
}
