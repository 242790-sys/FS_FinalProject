import { Link } from 'react-router';
import { useNow } from '../../hooks/useNow';
import { plural, relativeTime } from '../../lib/articles';
import { formatDateTime } from '../../lib/format';
import type { CommunityPostSummary } from '../../types';
import { Highlight } from '../search/Highlight';

/** One post in a feed or in search results. */
export function PostRow({
  post: p,
  showCommunity = false,
}: {
  post: CommunityPostSummary;
  showCommunity?: boolean;
}) {
  const now = useNow();
  return (
    <li className="community-row">
      <h2>
        <Link to={`/communities/${p.community.slug}/posts/${p.id}`}>{p.title}</Link>
      </h2>
      <p className="community-text">{p.headline ? <Highlight text={p.headline} /> : p.excerpt}</p>
      <p className="community-meta">
        <Link to={`/author/${p.author.id}`}>{p.author.name}</Link>
        {showCommunity && (
          <span>
            in <Link to={`/communities/${p.community.slug}`}>{p.community.name}</Link>
          </span>
        )}
        <time dateTime={p.createdAt} title={formatDateTime(p.createdAt)}>
          {relativeTime(p.createdAt, Math.max(now, Date.parse(p.createdAt) || 0))}
        </time>
        <span>{plural(p.commentCount, 'comment')}</span>
        {p.editedAt && <span>Edited</span>}
        {p.state === 'HIDDEN' && <strong>Hidden from members</strong>}
      </p>
    </li>
  );
}
