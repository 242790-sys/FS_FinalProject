import { Button, ButtonLink } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/EmptyState';
import { FormError } from '../../components/ui/Field';
import { PageLoader } from '../../components/ui/Spinner';

/** What a community page shows until there is a community to show. */
export function CommunityStates({
  error,
  onRetry,
}: {
  error?: { message: string; status?: number };
  onRetry: () => void;
}) {
  if (!error) return <PageLoader label="Loading community…" />;
  if (error.status === 404) {
    return (
      <div className="page">
        <title>Community not found · Sonder</title>
        <h1>Community not found</h1>
        <EmptyState
          message="Check the address, or look for it in the list."
          action={<ButtonLink to="/communities">See all communities</ButtonLink>}
        />
      </div>
    );
  }
  return (
    <div className="page">
      <FormError>{error.message}</FormError>
      <Button className="retry-button" onClick={onRetry}>
        Try again
      </Button>
    </div>
  );
}
