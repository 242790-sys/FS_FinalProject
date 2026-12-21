import { useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router';
import { listCommunities, listCommunityPosts, searchPosts } from '../../api/communities';
import { useAuth } from '../../context/auth';
import type { CommunityDetail, CommunityPostSort } from '../../types';
import { Button, ButtonLink } from '../ui/Button';
import { EmptyState } from '../ui/EmptyState';
import { FormError, Input, Select } from '../ui/Field';
import { Pagination } from '../ui/Pagination';
import { PageLoader } from '../ui/Spinner';
import { PostRow } from './PostRow';
import { existingPage, useLoad } from './useLoad';

const LIMIT = 10;
const SORTS: Record<CommunityPostSort, string> = {
  relevance: 'Best match',
  newest: 'Newest',
  active: 'Latest activity',
};

/**
 * Posts with search, sorting and pages, all kept in the address: one community's feed, or
 * without `community`, posts from every community the person may read.
 */
export function PostFeed({ community }: { community?: CommunityDetail }) {
  const { user, status } = useAuth();
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const inCommunity = community?.id ?? params.get('community') ?? '';
  const sortParam = params.get('sort');
  const sort: CommunityPostSort =
    sortParam === 'newest' || sortParam === 'active' ? sortParam : q ? 'relevance' : 'newest';
  const page = Math.max(1, Math.floor(Number(params.get('page'))) || 1);

  // The field follows the address bar (back, forward).
  const [search, setSearch] = useState(q);
  const [lastQ, setLastQ] = useState(q);
  if (q !== lastQ) {
    setLastQ(q);
    setSearch(q);
  }

  const viewer = status === 'loading' ? null : (user?.id ?? 'visitor');
  // Joining a community or a new role in it can change what is listed.
  const scope = community ? `own|${community.membership?.role}` : 'all';
  const { data, error, loading, reload } = useLoad(
    viewer && JSON.stringify([viewer, scope, inCommunity, q, sort, page]),
    () =>
      existingPage(page, (p) => {
        const query = { q, sort, page: p, limit: LIMIT };
        return community
          ? listCommunityPosts(community.id, query)
          : searchPosts({ ...query, communityId: inCommunity });
      }),
    "Couldn't load posts. Check your connection and try again.",
  );
  const choices = useLoad(
    community ? null : viewer,
    () => listCommunities({ limit: 50 }),
    "Couldn't load communities.",
  );

  function withParams(changes: Record<string, string>) {
    const next = new URLSearchParams(params);
    next.delete('page');
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    return next;
  }

  function submitSearch(e: FormEvent) {
    e.preventDefault();
    setParams(withParams({ q: search.trim(), sort: '' }));
  }

  let content;
  if (error) {
    content = (
      <div className="table-state">
        <FormError>{error.message}</FormError>
        <Button className="retry-button" onClick={reload}>
          Try again
        </Button>
      </div>
    );
  } else if (!data || (loading && data.data.length === 0)) {
    content = <PageLoader label="Loading posts…" />;
  } else if (data.data.length === 0) {
    content =
      q || (!community && inCommunity) ? (
        <EmptyState
          message={
            community ? 'No posts match. Try other words.' : 'No posts match. Try another search.'
          }
          action={
            <Button onClick={() => setParams(withParams({ q: '', sort: '', community: '' }))}>
              Clear search
            </Button>
          }
        />
      ) : (
        <EmptyState
          message={community?.can.takePart ? 'No posts yet. Write the first one.' : 'No posts yet.'}
          action={
            community?.can.takePart && (
              <ButtonLink to={`/communities/${community.slug}/new`}>Write a post</ButtonLink>
            )
          }
        />
      );
  } else {
    content = (
      <section
        aria-label={q ? 'Posts found' : 'Posts'}
        aria-busy={loading}
        className={loading ? 'loading-overlay' : undefined}
      >
        <ul className="community-list">
          {data.data.map((p) => (
            <PostRow key={p.id} post={p} showCommunity={!community} />
          ))}
        </ul>
        {data.meta.totalPages > 1 && (
          <Pagination
            {...data.meta}
            onPageChange={(p) => setParams(withParams({ page: String(p) }))}
            label="Post pages"
          />
        )}
      </section>
    );
  }

  return (
    <>
      <form className="community-filters" role="search" aria-label="Posts" onSubmit={submitSearch}>
        <Input
          type="search"
          label="Search posts"
          value={search}
          maxLength={100}
          onChange={(e) => setSearch(e.target.value)}
        />
        {!community && (
          <Select
            label="Community"
            value={inCommunity}
            error={choices.error?.message}
            onChange={(e) => setParams(withParams({ community: e.target.value }))}
          >
            <option value="">All communities</option>
            {/* Keeps the choice visible while the list loads, or if it isn't in it. */}
            {inCommunity && !choices.data?.data.some((c) => c.id === inCommunity) && (
              <option value={inCommunity}>
                {data?.data.find((p) => p.community.id === inCommunity)?.community.name ??
                  'Chosen community'}
              </option>
            )}
            {choices.data?.data.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        )}
        <Select
          label="Sort by"
          value={sort}
          onChange={(e) => setParams(withParams({ sort: e.target.value }))}
        >
          {Object.entries(SORTS)
            .filter(([key]) => q || key !== 'relevance')
            .map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
        </Select>
        <Button type="submit">Search</Button>
      </form>
      {content}
    </>
  );
}
