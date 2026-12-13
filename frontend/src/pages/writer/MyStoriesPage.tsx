import { PenSquare } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { deleteArticle, listMyArticles } from '../../api/articles';
import { getErrorMessage } from '../../api/errors';
import { StatusBadge } from '../../components/articles/StatusBadge';
import { RightRailContent } from '../../components/layout/RightRail';
import { Button, ButtonLink } from '../../components/ui/Button';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { FormError } from '../../components/ui/Field';
import { EmptyState } from '../../components/ui/EmptyState';
import { Pagination } from '../../components/ui/Pagination';
import { PageLoader } from '../../components/ui/Spinner';
import { TabNav } from '../../components/ui/TabNav';
import { useToast } from '../../components/ui/toast-context';
import { formatDateTime } from '../../lib/format';
import { isEditable, plural, statusHelp, STATUS_LABELS } from '../../lib/articles';
import type { ArticleStatus, ArticleSummary, PageMeta } from '../../types';

interface StoryTab {
  key: string;
  label: string;
  statuses: ArticleStatus[];
  empty: string;
}

/**
 * Tabs by status (docs/07 §4.2). APPROVED has no tab of its own: it is still waiting
 * for an editor (to publish), so it is listed under "In review" with its own badge.
 */
const STORY_TABS: StoryTab[] = [
  {
    key: 'drafts',
    label: 'Drafts',
    statuses: ['DRAFT'],
    empty: 'No drafts yet. Write your first story.',
  },
  {
    key: 'review',
    label: 'In review',
    statuses: ['UNDER_REVIEW', 'APPROVED'],
    empty: 'Nothing in review. Stories you submit appear here.',
  },
  {
    key: 'changes',
    label: 'Changes requested',
    statuses: ['CHANGES_REQUESTED'],
    empty: 'No stories need changes right now.',
  },
  {
    key: 'published',
    label: 'Published',
    statuses: ['PUBLISHED'],
    empty: 'Nothing published yet. Approved stories go live here.',
  },
  {
    key: 'rejected',
    label: 'Not accepted',
    statuses: ['REJECTED'],
    empty: 'No stories here. Stories an editor doesn’t accept appear here.',
  },
];

const LOAD_FAILED = "Couldn't load your stories. Check your connection and try again.";

export function MyStoriesPage() {
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const tab = STORY_TABS.find((t) => t.key === params.get('tab')) ?? STORY_TABS[0];
  const page = Math.max(1, Number(params.get('page')) || 1);

  const [rows, setRows] = useState<ArticleSummary[] | null>(null);
  const [meta, setMeta] = useState<PageMeta | null>(null);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  const [pendingDelete, setPendingDelete] = useState<ArticleSummary | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const requestKey = `${tab.key}:${page}:${reload}`;

  useEffect(() => {
    let cancelled = false;
    listMyArticles({ status: tab.statuses, page, limit: 10 })
      .then((res) => {
        if (cancelled) return;
        setRows(res.data);
        setMeta(res.meta);
        setError(null);
        setLoadedKey(requestKey);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(getErrorMessage(err, LOAD_FAILED));
        setLoadedKey(requestKey);
      });
    return () => {
      cancelled = true;
    };
    // tab.statuses is derived from tab.key
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab.key, page, reload]);

  const loading = loadedKey !== requestKey;

  function goToPage(p: number) {
    const next = new URLSearchParams(params);
    next.set('page', String(p));
    setParams(next, { replace: true });
  }

  async function confirmDelete() {
    if (!pendingDelete) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteArticle(pendingDelete.id);
      toast('Draft deleted');
      setPendingDelete(null);
      setReload((n) => n + 1);
    } catch (err) {
      setDeleteError(getErrorMessage(err, "Couldn't delete the draft. Try again in a moment."));
    } finally {
      setDeleting(false);
    }
  }

  const writeAction = (
    <ButtonLink to="/write" variant="primary" icon={<PenSquare size={18} aria-hidden="true" />}>
      Write
    </ButtonLink>
  );

  return (
    <div className="page">
      <title>My stories · Sonder</title>
      <div className="page-header">
        <div>
          <h1>My stories</h1>
          <p>Drafts, submissions and published stories.</p>
        </div>
        {writeAction}
      </div>

      <TabNav
        label="Story status"
        current={tab.key}
        items={STORY_TABS.map((t) => ({
          key: t.key,
          label: t.label,
          to: t.key === 'drafts' ? '/me/stories' : `/me/stories?tab=${t.key}`,
        }))}
      />

      <RightRailContent>
        <section className="rail-section">
          <h2>What the statuses mean</h2>
          <ul>
            {(
              [
                'DRAFT',
                'UNDER_REVIEW',
                'CHANGES_REQUESTED',
                'APPROVED',
                'PUBLISHED',
                'REJECTED',
              ] as const
            ).map((s) => (
              <li key={s}>
                <strong>{STATUS_LABELS[s]}:</strong> {statusHelp(s)}
              </li>
            ))}
          </ul>
        </section>
      </RightRailContent>

      {error && !loading && (
        <div className="table-state">
          <FormError>{error}</FormError>
          <Button className="retry-button" onClick={() => setReload((n) => n + 1)}>
            Try again
          </Button>
        </div>
      )}

      {!error && rows === null && <PageLoader label="Loading your stories…" />}

      {!error && rows !== null && !loading && rows.length === 0 && (
        <EmptyState message={tab.empty} action={tab.key === 'drafts' ? writeAction : undefined} />
      )}

      {!error && rows !== null && (loading || rows.length > 0) && (
        <div className={loading ? 'loading-overlay' : undefined} aria-busy={loading}>
          <table className="data-table">
            <caption className="visually-hidden">{tab.label}</caption>
            <thead>
              <tr>
                <th scope="col">Title</th>
                <th scope="col">Status</th>
                <th scope="col">Last updated</th>
                {tab.key === 'published' && <th scope="col">Views</th>}
                <th scope="col">
                  <span className="visually-hidden">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((a) => {
                const editable = isEditable(a.status);
                const title = a.title.trim() || 'Untitled story';
                const viewHref =
                  a.status === 'PUBLISHED' && a.slug ? `/article/${a.slug}` : `/write/${a.id}`;
                const hasFeedback = a.status === 'CHANGES_REQUESTED' || a.status === 'REJECTED';
                return (
                  <tr key={a.id}>
                    <td data-label="Title">
                      <div>
                        <Link to={editable ? `/write/${a.id}` : viewHref} className="cell-primary">
                          {title}
                        </Link>
                        {a.excerpt && <div className="cell-sub">{a.excerpt}</div>}
                      </div>
                    </td>
                    <td data-label="Status">
                      <StatusBadge status={a.status} />
                    </td>
                    <td data-label="Last updated">
                      <time dateTime={a.updatedAt}>{formatDateTime(a.updatedAt)}</time>
                    </td>
                    {tab.key === 'published' && (
                      <td data-label="Views">{plural(a.viewCount, 'view')}</td>
                    )}
                    <td data-label="Actions">
                      <div className="row-actions">
                        {editable ? (
                          <ButtonLink to={`/write/${a.id}`} size="sm" aria-label={`Edit ${title}`}>
                            Edit
                          </ButtonLink>
                        ) : (
                          a.status !== 'REJECTED' && (
                            <ButtonLink to={viewHref} size="sm" aria-label={`View ${title}`}>
                              View
                            </ButtonLink>
                          )
                        )}
                        {hasFeedback && (
                          <ButtonLink
                            to={`/write/${a.id}#feedback`}
                            size="sm"
                            aria-label={`View feedback on ${title}`}
                          >
                            View feedback
                          </ButtonLink>
                        )}
                        {a.status === 'DRAFT' && (
                          <Button
                            size="sm"
                            variant="danger"
                            aria-label={`Delete ${title}`}
                            onClick={() => {
                              setDeleteError(null);
                              setPendingDelete(a);
                            }}
                          >
                            Delete
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {meta && meta.totalPages > 1 && (
            <Pagination
              page={meta.page}
              totalPages={meta.totalPages}
              total={meta.total}
              limit={meta.limit}
              onPageChange={goToPage}
              label={`${tab.label} pages`}
            />
          )}
        </div>
      )}

      <ConfirmDialog
        open={!!pendingDelete}
        title="Delete draft?"
        confirmLabel="Delete draft"
        onConfirm={confirmDelete}
        onCancel={() => !deleting && setPendingDelete(null)}
        busy={deleting}
        error={deleteError}
      >
        <p>“{pendingDelete?.title.trim() || 'Untitled story'}” will be removed from your drafts.</p>
      </ConfirmDialog>
    </div>
  );
}
