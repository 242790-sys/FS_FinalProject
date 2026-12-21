import { Link } from 'react-router';
import { plural } from '../../lib/articles';
import { COMMUNITY_ROLE_LABELS, type CommunitySummary } from '../../types';

/** One community in the directory. */
export function CommunityRow({ community: c }: { community: CommunitySummary }) {
  return (
    <li className="community-row">
      <h2>
        <Link to={`/communities/${c.slug}`}>{c.name}</Link>
      </h2>
      <p className="community-text">{c.description}</p>
      <p className="community-meta">
        <span>{c.topic.name}</span>
        <span>{plural(c.memberCount, 'member')}</span>
        {c.postCount !== null && <span>{plural(c.postCount, 'post')}</span>}
        {c.visibility === 'PRIVATE' && <span>Private</span>}
        {c.archived && <span>Archived</span>}
        {c.membership?.status === 'ACTIVE' && (
          <span>
            {c.membership.role === 'MEMBER' ? 'Joined' : COMMUNITY_ROLE_LABELS[c.membership.role]}
          </span>
        )}
      </p>
    </li>
  );
}
