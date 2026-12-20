import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { listCommunityMembers } from '../../api/communities';
import { useDebounce } from '../../hooks/useDebounce';
import { COMMUNITY_ROLE_LABELS, type CommunityMember } from '../../types';
import { Avatar } from '../layout/AvatarMenu';
import { Button } from '../ui/Button';
import { EmptyState } from '../ui/EmptyState';
import { FormError, Input } from '../ui/Field';
import { Pagination } from '../ui/Pagination';
import { PageLoader } from '../ui/Spinner';
import { existingPage, useLoad } from './useLoad';

const LIMIT = 20;

/** Members with a name filter. The list loads again when `version` changes. */
export function MemberList({
  communityId,
  version = '',
  actions,
}: {
  communityId: string;
  version?: string | number;
  actions?: (member: CommunityMember) => ReactNode;
}) {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const q = useDebounce(search.trim(), 250);
  const { data, error, loading, reload } = useLoad(
    JSON.stringify([communityId, q, page, version]),
    () =>
      existingPage(page, (p) => listCommunityMembers(communityId, { q, page: p, limit: LIMIT })),
    "Couldn't load the members. Try again in a moment.",
  );

  return (
    <>
      <div className="community-filters">
        <Input
          type="search"
          label="Find a member"
          value={search}
          maxLength={100}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
        />
      </div>
      {error ? (
        <div className="table-state">
          <FormError>{error.message}</FormError>
          <Button className="retry-button" onClick={reload}>
            Try again
          </Button>
        </div>
      ) : !data ? (
        <PageLoader label="Loading members…" />
      ) : data.data.length === 0 ? (
        <EmptyState message={q ? `No members called “${q}”.` : 'No members yet.'} />
      ) : (
        <div className={loading ? 'loading-overlay' : undefined} aria-busy={loading}>
          <ul className="community-list" aria-label="Members">
            {data.data.map((m) => (
              <li key={m.id} className="member-row">
                <div className="member-person">
                  <Avatar user={m} size={40} />
                  <div>
                    <Link className="member-name" to={`/author/${m.id}`}>
                      {m.name}
                    </Link>
                    <p className="member-role">{COMMUNITY_ROLE_LABELS[m.role]}</p>
                  </div>
                </div>
                {actions && <div className="row-actions">{actions(m)}</div>}
              </li>
            ))}
          </ul>
          {data.meta.totalPages > 1 && (
            <Pagination {...data.meta} onPageChange={setPage} label="Member pages" />
          )}
        </div>
      )}
    </>
  );
}
