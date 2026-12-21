import { Plus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { listCategories } from '../../api/categories';
import { createCommunity, listCommunities } from '../../api/communities';
import { CommunityForm } from '../../components/communities/CommunityForm';
import { CommunityRow } from '../../components/communities/CommunityRow';
import { PostFeed } from '../../components/communities/PostFeed';
import { existingPage, useLoad } from '../../components/communities/useLoad';
import { RightRailContent } from '../../components/layout/RightRail';
import { Button, ButtonLink } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/EmptyState';
import { FormError, Input, Select } from '../../components/ui/Field';
import { Pagination } from '../../components/ui/Pagination';
import { PageLoader } from '../../components/ui/Spinner';
import { TabNav } from '../../components/ui/TabNav';
import { useToast } from '../../components/ui/toast-context';
import { useAuth } from '../../context/auth';
import '../../components/communities/Communities.css';

const LIMIT = 10;

/** `/communities`: search, topic filter, All and Joined, and posts across them (docs/07 §4.1). */
export default function CommunitiesPage() {
  const { user, status } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const topic = params.get('topic') ?? '';
  const joined = !!user && params.get('tab') === 'joined';
  const posts = params.get('tab') === 'posts';
  const page = Math.max(1, Math.floor(Number(params.get('page'))) || 1);
  const [creating, setCreating] = useState(false);

  // The field follows the address bar (back, forward).
  const [search, setSearch] = useState(q);
  const [lastQ, setLastQ] = useState(q);
  if (q !== lastQ) {
    setLastQ(q);
    setSearch(q);
  }

  const topics = useLoad('topics', listCategories, "Couldn't load topics.");
  // Wait for the session check: the answer depends on who is asking.
  const viewer = status === 'loading' ? null : (user?.id ?? 'visitor');
  const { data, error, loading, reload } = useLoad(
    posts ? null : viewer && JSON.stringify([viewer, q, topic, joined, page]),
    () => existingPage(page, (p) => listCommunities({ q, topic, joined, page: p, limit: LIMIT })),
    "Couldn't load communities. Check your connection and try again.",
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
  const tabLink = (tab: string) => {
    // Sorting and the community filter belong to posts, topics to communities.
    const query = withParams({ tab, topic: tab === 'posts' ? '' : topic, community: '', sort: '' });
    return query.size ? `/communities?${query}` : '/communities';
  };

  function submitSearch(e: FormEvent) {
    e.preventDefault();
    setParams(withParams({ q: search.trim() }));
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
    content = <PageLoader label="Loading communities…" />;
  } else if (data.data.length === 0) {
    content =
      q || topic ? (
        <EmptyState
          message="No communities match. Try other words or another topic."
          action={
            <ButtonLink to={joined ? '/communities?tab=joined' : '/communities'}>
              Clear filters
            </ButtonLink>
          }
        />
      ) : joined ? (
        <EmptyState
          message="You haven't joined a community yet."
          action={<ButtonLink to="/communities">See all communities</ButtonLink>}
        />
      ) : (
        <EmptyState message="There are no communities yet." />
      );
  } else {
    content = (
      <section
        aria-label={joined ? 'Communities you joined' : 'All communities'}
        aria-busy={loading}
        className={loading ? 'loading-overlay' : undefined}
      >
        <ul className="community-list">
          {data.data.map((c) => (
            <CommunityRow key={c.id} community={c} />
          ))}
        </ul>
        {data.meta.totalPages > 1 && (
          <Pagination
            {...data.meta}
            onPageChange={(p) => setParams(withParams({ page: String(p) }))}
            label="Community pages"
          />
        )}
      </section>
    );
  }

  return (
    <div className="page">
      <title>Communities · Sonder</title>
      <div className="page-header">
        <div>
          <h1>Communities</h1>
          <p>Groups of readers and writers around one topic.</p>
        </div>
        {user?.role === 'ADMIN' && !creating && (
          <Button
            variant="primary"
            icon={<Plus size={16} aria-hidden="true" />}
            onClick={() => setCreating(true)}
          >
            New community
          </Button>
        )}
      </div>

      {creating && (
        <section className="community-new" aria-labelledby="new-community">
          <h2 id="new-community">New community</h2>
          <CommunityForm
            submitLabel="Create community"
            onCancel={() => setCreating(false)}
            onSubmit={async (input) => {
              const created = await createCommunity(input);
              toast(`${created.name} created`);
              navigate(`/communities/${created.slug}`);
            }}
          />
        </section>
      )}

      <TabNav
        label="Communities and posts"
        current={posts ? 'posts' : joined ? 'joined' : 'all'}
        items={[
          { key: 'all', label: 'All', to: tabLink('') },
          ...(user ? [{ key: 'joined', label: 'Joined', to: tabLink('joined') }] : []),
          { key: 'posts', label: 'Posts', to: tabLink('posts') },
        ]}
      />

      {posts ? (
        <PostFeed />
      ) : (
        <>
          <form
            className="community-filters"
            role="search"
            aria-label="Communities"
            onSubmit={submitSearch}
          >
            <Input
              type="search"
              label="Search communities"
              value={search}
              maxLength={100}
              onChange={(e) => setSearch(e.target.value)}
            />
            <Select
              label="Filter by topic"
              value={topic}
              onChange={(e) => setParams(withParams({ topic: e.target.value }))}
            >
              <option value="">All topics</option>
              {/* Keeps the choice visible while topics load, or if it no longer exists. */}
              {topic && !topics.data?.some((t) => t.slug === topic) && (
                <option value={topic}>{topic}</option>
              )}
              {topics.data?.map((t) => (
                <option key={t.id} value={t.slug}>
                  {t.name}
                </option>
              ))}
            </Select>
            <Button type="submit">Search</Button>
          </form>

          {content}
        </>
      )}

      <RightRailContent>
        <section className="rail-section">
          <h2>How communities work</h2>
          <ul>
            <li>Anyone can read public communities. Join to post and comment.</li>
            <li>Each community has its own administrator and moderators.</li>
          </ul>
        </section>
        <section className="rail-section">
          <h2>Privacy</h2>
          <ul>
            <li>When you join, other members can see your name in the member list.</li>
            <li>
              Sonder's site administrators can open every community, including private ones, for
              moderation and safety.
            </li>
          </ul>
        </section>
      </RightRailContent>
    </div>
  );
}
