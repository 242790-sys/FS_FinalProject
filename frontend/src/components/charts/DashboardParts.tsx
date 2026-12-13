import type { ReactNode } from 'react';
import { Button } from '../ui/Button';
import { FormError } from '../ui/Field';
import './Dashboard.css';

/** Grey placeholder blocks in the shape of the dashboard. Static (no shimmer). */
export function DashboardSkeleton({ label, figures = 4 }: { label: string; figures?: number }) {
  return (
    <div className="dashboard-skeleton" aria-busy="true" role="status">
      <span className="visually-hidden">{label}</span>
      <div className="skeleton-figures" aria-hidden="true">
        {Array.from({ length: figures }, (_, i) => (
          <div key={i}>
            <span className="skeleton-line is-short" />
            <span className="skeleton-line is-figure" />
          </div>
        ))}
      </div>
      <span className="skeleton-block" aria-hidden="true" />
      <span className="skeleton-line" aria-hidden="true" />
      <span className="skeleton-line" aria-hidden="true" />
    </div>
  );
}

export function DashboardError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="dashboard-error">
      <FormError>{message}</FormError>
      <Button className="retry-button" onClick={onRetry}>
        Try again
      </Button>
    </div>
  );
}

/** A titled part of a dashboard; sections are separated by dividers, not cards. */
export function DashboardSection({
  id,
  title,
  description,
  children,
}: {
  id: string;
  title: string;
  description?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="dashboard-section" aria-labelledby={`${id}-heading`}>
      <div className="dashboard-section-head">
        <h2 id={`${id}-heading`}>{title}</h2>
        {description && <p>{description}</p>}
      </div>
      {children}
    </section>
  );
}
