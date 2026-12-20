import { Link, useParams } from 'react-router';
import { JoinButton } from '../../components/communities/JoinButton';
import { MemberList } from '../../components/communities/MemberList';
import { RightRailContent } from '../../components/layout/RightRail';
import { ButtonLink } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/EmptyState';
import { plural } from '../../lib/articles';
import { formatDate } from '../../lib/format';
import { COMMUNITY_ROLE_LABELS } from '../../types';
import { CommunityStates } from './CommunityStates';
import { useCommunity } from './useCommunity';
import '../../components/communities/Communities.css';

/** `/communities/:slug` (docs/07 §4.1). Posts arrive with phase C2. */
export default function CommunityPage() {
  const { slug = '' } = useParams();
  const { community: c, error, reload, setData } = useCommunity(slug);
  if (!c) return <CommunityStates error={error} onRetry={reload} />;

  return (
    <div className="page">
      <title>{`${c.name} · Sonder`}</title>
      <div className="page-header">
        <div className="community-header-text">
          <p className="page-kicker">
            <Link to="/communities">Communities</Link>
          </p>
          <h1>{c.name}</h1>
          <p className="community-text">{c.description}</p>
          <p className="community-meta">
            <Link to={`/category/${c.topic.slug}`}>{c.topic.name}</Link>
            <span>{plural(c.memberCount, 'member')}</span>
            {c.visibility === 'PRIVATE' && <span>Private</span>}
            {c.membership?.status === 'ACTIVE' && (
              <span>You: {COMMUNITY_ROLE_LABELS[c.membership.role]}</span>
            )}
          </p>
        </div>
        <div className="community-actions">
          {c.can.manage && <ButtonLink to={`/communities/${c.slug}/manage`}>Manage</ButtonLink>}
          <JoinButton community={c} onJoined={setData} onLeft={reload} />
        </div>
      </div>

      {c.archived && (
        <p className="community-notice">This community is archived, so nobody can join it.</p>
      )}
      {c.needsAdministrator && (
        <p className="community-notice">
          Nobody runs this community: its administrator's account is deactivated.{' '}
          <Link to={`/communities/${c.slug}/manage`}>Choose a new one</Link>
        </p>
      )}

      {c.can.seeMembers ? (
        <section aria-labelledby="community-members">
          <h2 id="community-members">Members</h2>
          <MemberList communityId={c.id} version={c.memberCount} />
        </section>
      ) : (
        <EmptyState
          message={
            c.can.read
              ? 'Members can see who else is here.'
              : 'This community is private. Only its members can see what is inside.'
          }
        />
      )}

      <RightRailContent>
        {c.team.length > 0 && (
          <section className="rail-section">
            <h2>Who runs it</h2>
            <ul className="community-team">
              {c.team.map((m) => (
                <li key={m.id}>
                  <Link to={`/author/${m.id}`}>{m.name}</Link>
                  <br />
                  {COMMUNITY_ROLE_LABELS[m.role]}
                </li>
              ))}
            </ul>
          </section>
        )}
        <section className="rail-section">
          <h2>About</h2>
          <p>Started {formatDate(c.createdAt)}.</p>
        </section>
        <section className="rail-section">
          <h2>Privacy</h2>
          <p>
            {c.visibility === 'PRIVATE'
              ? "Only members can see what is inside. Sonder's site administrators can open it too, for moderation and safety."
              : 'Anyone can read this community. Only members and site administrators can see the member list.'}
          </p>
        </section>
      </RightRailContent>
    </div>
  );
}
