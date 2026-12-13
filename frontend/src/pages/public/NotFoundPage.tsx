import { ButtonLink } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/EmptyState';

export function NotFoundPage() {
  return (
    <div className="page">
      <title>Page not found · Sonder</title>
      <div className="page-header">
        <h1>Page not found</h1>
      </div>
      <EmptyState
        message="This page doesn't exist or has moved."
        action={<ButtonLink to="/">Go to Home</ButtonLink>}
      />
    </div>
  );
}
