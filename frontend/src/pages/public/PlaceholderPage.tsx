import type { ReactNode } from 'react';
import { ButtonLink } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/EmptyState';

/** Simple page frame: heading + EmptyState (one sentence + one action). */
export function PlaceholderPage({
  title,
  message = 'Coming in a later milestone.',
  action,
}: {
  title: string;
  message?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="page">
      <title>{`${title} · Sonder`}</title>
      <div className="page-header">
        <h1>{title}</h1>
      </div>
      <EmptyState message={message} action={action ?? <ButtonLink to="/">Go to Home</ButtonLink>} />
    </div>
  );
}
