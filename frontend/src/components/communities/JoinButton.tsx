import { useState } from 'react';
import { joinCommunity, leaveCommunity } from '../../api/communities';
import { getErrorMessage } from '../../api/errors';
import { useAuth } from '../../context/auth';
import { loginPath } from '../../routes/landing';
import type { CommunityDetail } from '../../types';
import { Button, ButtonLink } from '../ui/Button';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { FieldError } from '../ui/Field';
import { useToast } from '../ui/toast-context';

/**
 * Join or leave. Shows nothing when neither is possible: for the community administrator (who
 * has to hand the community over first), an archived community, or a private one.
 */
export function JoinButton({
  community: c,
  onJoined,
  onLeft,
}: {
  community: CommunityDetail;
  onJoined: (community: CommunityDetail) => void;
  onLeft: () => void;
}) {
  const { user } = useAuth();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  async function join() {
    setBusy(true);
    setError(null);
    try {
      onJoined(await joinCommunity(c.id));
      toast(`You joined ${c.name}`);
    } catch (err) {
      setError(getErrorMessage(err, "Couldn't join. Try again."));
    } finally {
      setBusy(false);
    }
  }

  async function leave() {
    setBusy(true);
    setError(null);
    try {
      await leaveCommunity(c.id);
      setConfirming(false);
      toast(`You left ${c.name}`);
      onLeft();
    } catch (err) {
      setError(getErrorMessage(err, "Couldn't leave. Try again."));
    } finally {
      setBusy(false);
    }
  }

  if (c.membership?.status === 'ACTIVE') {
    if (c.membership.role === 'ADMINISTRATOR') return null;
    return (
      <>
        <Button onClick={() => setConfirming(true)}>Leave</Button>
        <ConfirmDialog
          open={confirming}
          title={`Leave ${c.name}?`}
          confirmLabel="Leave"
          onConfirm={leave}
          onCancel={() => {
            setConfirming(false);
            setError(null);
          }}
          busy={busy}
          error={error}
        >
          <p>
            {c.archived || c.visibility === 'PRIVATE'
              ? "You can't join again yourself while it is archived or private."
              : c.membership.role === 'MODERATOR'
                ? 'You will no longer be a moderator. If you join again, you start as a member.'
                : 'You can join again at any time.'}
          </p>
        </ConfirmDialog>
      </>
    );
  }
  if (c.membership || c.archived || c.visibility === 'PRIVATE') return null;
  if (!user) {
    return (
      <ButtonLink variant="primary" to={loginPath(`/communities/${c.slug}`)}>
        Log in to join
      </ButtonLink>
    );
  }
  return (
    <>
      <Button variant="primary" onClick={join} busy={busy}>
        Join
      </Button>
      {error && <FieldError>{error}</FieldError>}
    </>
  );
}
