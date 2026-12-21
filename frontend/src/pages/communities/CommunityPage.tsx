import { Plus } from 'lucide-react';
import { Link, useParams, useSearchParams } from 'react-router';
import { JoinButton } from '../../components/communities/JoinButton';
import { MemberList } from '../../components/communities/MemberList';
import { PostFeed } from '../../components/communities/PostFeed';
import { RightRailContent } from '../../components/layout/RightRail';
import { ButtonLink } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/EmptyState';
import { TabNav } from '../../components/ui/TabNav';
import { plural } from '../../lib/articles';
import { formatDate } from '../../lib/format';
import { COMMUNITY_ROLE_LABELS } from '../../types';
import { CommunityStates } from './CommunityStates';
import { useCommunity } from './useCommunity';
import '../../components/communities/Communities.css';

/** `/communities/:slug` (docs/07 §4.1): posts, and for members a list of who else is here. */
export default function CommunityPage() {
  const { slug = '' } = useParams();
  const [params] = useSearchParams();
  const { community: c, error, reload, setData } = useCommunity(slug);
  if (!c) return <CommunityStates error={error} onRetry={reload} />;
  const home = `/communities/${c.slug}`;
  const members = c.can.seeMembers && params.get('tab') === 'members';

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
            {c.postCount !== null && <span>{plural(c.postCount, 'post')}</span>}
            {c.visibility === 'PRIVATE' && <span>Private</span>}
            {c.membership?.status === 'ACTIVE' && (
              <span>You: {COMMUNITY_ROLE_LABELS[c.membership.role]}</span>
            )}
          </p>
        </div>
        <div className="community-actions">
          {c.can.takePart && (
            <ButtonLink
              variant="primary"
              icon={<Plus size={16} aria-hidden="true" />}
              to={`${home}/new`}
            >
              New post
            </ButtonLink>
          )}
          {c.can.manage && <ButtonLink to={`${home}/manage`}>Manage</ButtonLink>}
          <JoinButton community={c} onJoined={setData} onLeft={reload} />
        </div>
      </div>

      {c.archived && (
        <p className="community-notice">
          This community is archived. You can read it, but nobody can join, post or comment.
        </p>
      )}
      {c.needsAdministrator && (
        <p className="community-notice">
          Nobody runs this community: its administrator's account is deactivated.{' '}
          <Link to={`${home}/manage`}>Choose a new one</Link>
        </p>
      )}

      {c.can.seeMembers && (
        <TabNav
          label="Community"
          current={members ? 'members' : 'posts'}
          items={[
            { key: 'posts', label: 'Posts', to: home },
            { key: 'members', label: 'Members', to: `${home}?tab=members` },
          ]}
        />
      )}
      {members ? (
        <section aria-labelledby="community-members">
          <h2 id="community-members">Members</h2>
          <MemberList communityId={c.id} version={c.memberCount} />
        </section>
      ) : c.can.read ? (
        <PostFeed key={c.id} community={c} />
      ) : (
        <EmptyState message="This community is private. Only its members can see what is inside." />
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
