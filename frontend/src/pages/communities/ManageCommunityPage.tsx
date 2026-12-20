import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { changeCommunityRole, transferCommunity, updateCommunity } from '../../api/communities';
import { getErrorMessage } from '../../api/errors';
import { CommunityForm } from '../../components/communities/CommunityForm';
import { MemberList } from '../../components/communities/MemberList';
import { RightRailContent } from '../../components/layout/RightRail';
import { Button } from '../../components/ui/Button';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { FormError } from '../../components/ui/Field';
import { TabNav } from '../../components/ui/TabNav';
import { useToast } from '../../components/ui/toast-context';
import type { CommunityDetail, CommunityMember } from '../../types';
import { ForbiddenPage } from '../public/ForbiddenPage';
import { CommunityStates } from './CommunityStates';
import { useCommunity } from './useCommunity';
import '../../components/communities/Communities.css';

/** `/communities/:slug/manage`, for the community administrator and site admins. */
export default function ManageCommunityPage() {
  const { slug = '' } = useParams();
  const [params] = useSearchParams();
  const { community: c, error, reload, setData } = useCommunity(slug);
  if (!c) return <CommunityStates error={error} onRetry={reload} />;
  if (!c.can.manage) return <ForbiddenPage />;

  const tab = params.get('tab') === 'details' ? 'details' : 'members';
  const base = `/communities/${c.slug}/manage`;
  return (
    <div className="page">
      <title>{`Manage ${c.name} · Sonder`}</title>
      <div className="page-header">
        <div className="community-header-text">
          <p className="page-kicker">
            <Link to={`/communities/${c.slug}`}>{c.name}</Link>
          </p>
          <h1>Manage community</h1>
        </div>
      </div>
      {c.archived && (
        <p className="community-notice">
          This community is archived. Nothing here can change until a site administrator reopens it.
        </p>
      )}
      <TabNav
        label="Manage community"
        current={tab}
        items={[
          { key: 'members', label: 'Members', to: base },
          { key: 'details', label: 'Details', to: `${base}?tab=details` },
        ]}
      />
      {tab === 'members' ? (
        <Members community={c} onChange={setData} />
      ) : (
        <Details community={c} onChange={setData} />
      )}
      <RightRailContent>
        <section className="rail-section">
          <h2>Roles</h2>
          <ul>
            <li>There is always exactly one community administrator.</li>
            <li>Handing the community over makes the previous administrator a moderator.</li>
            <li>The community administrator has to hand it over before leaving.</li>
          </ul>
        </section>
      </RightRailContent>
    </div>
  );
}

interface SectionProps {
  community: CommunityDetail;
  onChange: (community: CommunityDetail) => void;
}

function Members({ community: c, onChange }: SectionProps) {
  const toast = useToast();
  const navigate = useNavigate();
  const [version, setVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [heir, setHeir] = useState<CommunityMember | null>(null);

  async function changeRole(m: CommunityMember) {
    const role = m.role === 'MEMBER' ? 'MODERATOR' : 'MEMBER';
    setBusy(true);
    setError(null);
    try {
      await changeCommunityRole(c.id, m.id, role);
      toast(role === 'MODERATOR' ? `${m.name} is now a moderator` : `${m.name} is now a member`);
    } catch (err) {
      setError(getErrorMessage(err, "Couldn't change the role. Try again."));
    } finally {
      // Also after a refusal: the list may be out of date.
      setVersion((v) => v + 1);
      setBusy(false);
    }
  }

  async function handOver() {
    if (!heir) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await transferCommunity(c.id, heir.id);
      toast(`${heir.name} now runs ${c.name}`);
      setHeir(null);
      if (updated.can.manage) {
        onChange(updated);
        setVersion((v) => v + 1);
      } else {
        navigate(`/communities/${c.slug}`, { replace: true });
      }
    } catch (err) {
      setError(getErrorMessage(err, "Couldn't hand the community over. Try again."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {error && !heir && <FormError>{error}</FormError>}
      <MemberList
        communityId={c.id}
        version={version}
        actions={(m) =>
          m.role === 'ADMINISTRATOR' || c.archived ? null : (
            <>
              <Button size="sm" disabled={busy} onClick={() => changeRole(m)}>
                {m.role === 'MEMBER' ? 'Make moderator' : 'Remove as moderator'}
                <span className="visually-hidden">: {m.name}</span>
              </Button>
              <Button
                size="sm"
                disabled={busy}
                onClick={() => {
                  setError(null);
                  setHeir(m);
                }}
              >
                Hand over <span className="visually-hidden">to {m.name}</span>
              </Button>
            </>
          )
        }
      />
      <ConfirmDialog
        open={!!heir}
        title={`Hand ${c.name} to ${heir?.name}?`}
        confirmLabel="Hand over"
        onConfirm={handOver}
        onCancel={() => {
          setHeir(null);
          setError(null);
        }}
        busy={busy}
        error={error}
      >
        <p>
          {c.membership?.role === 'ADMINISTRATOR'
            ? 'They become the community administrator and you become a moderator. Only they or a site administrator can give it back.'
            : 'They become the community administrator. The current one becomes a moderator.'}
        </p>
      </ConfirmDialog>
    </>
  );
}

function Details({ community: c, onChange }: SectionProps) {
  const toast = useToast();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function setArchived(archived: boolean) {
    setBusy(true);
    setError(null);
    try {
      onChange(await updateCommunity(c.id, { archived }));
      setConfirming(false);
      toast(archived ? `${c.name} archived` : `${c.name} is open again`);
    } catch (err) {
      setError(getErrorMessage(err, "Couldn't save the change. Try again."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {!c.archived && (
        <section className="form-section">
          <h2>Details</h2>
          <p>The web address stays the same when you change the name.</p>
          <CommunityForm
            initial={{ name: c.name, description: c.description, categoryId: c.topic.id }}
            submitLabel="Save details"
            onSubmit={async (input) => {
              onChange(await updateCommunity(c.id, input));
              toast('Details saved');
            }}
          />
        </section>
      )}
      {c.can.archive && (
        <section className="form-section">
          <h2>{c.archived ? 'Reopen' : 'Archive'}</h2>
          <p>
            {c.archived
              ? 'People can join again, and it can be changed again.'
              : 'Nobody can join or change an archived community. Nothing is deleted, and you can reopen it.'}
          </p>
          {error && !confirming && <FormError>{error}</FormError>}
          <div className="form-actions">
            {c.archived ? (
              <Button busy={busy} onClick={() => setArchived(false)}>
                Reopen community
              </Button>
            ) : (
              <Button variant="danger" onClick={() => setConfirming(true)}>
                Archive community
              </Button>
            )}
          </div>
          <ConfirmDialog
            open={confirming}
            title={`Archive ${c.name}?`}
            confirmLabel="Archive"
            onConfirm={() => setArchived(true)}
            onCancel={() => {
              setConfirming(false);
              setError(null);
            }}
            busy={busy}
            error={error}
          >
            <p>Nobody can join or change it until a site administrator reopens it.</p>
          </ConfirmDialog>
        </section>
      )}
    </>
  );
}
