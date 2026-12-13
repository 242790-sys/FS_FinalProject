import { Globe } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { getErrorCode, getErrorMessage, getStatus } from '../../api/errors';
import { getPublishQueue, publishArticle } from '../../api/reviews';
import { RightRailContent } from '../../components/layout/RightRail';
import { Button } from '../../components/ui/Button';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { FormError } from '../../components/ui/Field';
import { EmptyState } from '../../components/ui/EmptyState';
import { Pagination } from '../../components/ui/Pagination';
import { PageLoader } from '../../components/ui/Spinner';
import { useToast } from '../../components/ui/toast-context';
import { formatDateTime } from '../../lib/format';
import type { ArticleSummary, PageMeta } from '../../types';

const LOAD_FAILED = "Couldn't load the publish queue. Check your connection and try again.";
export const ALREADY_PUBLISHED_MESSAGE =
  "This story isn't waiting to be published any more. Someone may have published it already. The list has been refreshed.";

/** Approved stories waiting to go live (docs/07 §4.3). */
export default function PublishQueuePage() {
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const page = Math.max(1, Number(params.get('page')) || 1);

  const [rows, setRows] = useState<ArticleSummary[] | null>(null);
  const [meta, setMeta] = useState<PageMeta | null>(null);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const requestKey = `${page}:${reload}`;

  const [pending, setPending] = useState<ArticleSummary | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [publishError, setPublishError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    getPublishQueue({ page, limit: 20 })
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
    // requestKey is derived from page and reload
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, reload]);

  const loading = loadedKey !== requestKey;
  const total = meta?.total ?? rows?.length ?? 0;
  const heading = rows === null ? 'Publish queue' : `Publish queue (${total})`;

  function goToPage(p: number) {
    const next = new URLSearchParams(params);
    next.set('page', String(p));
    setParams(next, { replace: true });
  }

  async function confirmPublish() {
    if (!pending) return;
    setPublishing(true);
    setPublishError(null);
    try {
      const published = await publishArticle(pending.id);
      setPending(null);
      toast(
        'Published',
        published.slug
          ? { action: { label: 'View article', to: `/article/${published.slug}` } }
          : undefined,
      );
      setReload((n) => n + 1);
    } catch (err) {
      if (getErrorCode(err) === 'INVALID_TRANSITION' || getStatus(err) === 409) {
        setPublishError(ALREADY_PUBLISHED_MESSAGE);
        setReload((n) => n + 1);
      } else {
        setPublishError(getErrorMessage(err, "Couldn't publish the story. Try again in a moment."));
      }
    } finally {
      setPublishing(false);
    }
  }

  return (
    <div className="page">
      <title>{`${heading} · Sonder`}</title>
      <div className="page-header">
        <div>
          <h1>{heading}</h1>
          <p>Approved stories waiting to go live.</p>
        </div>
        <Button onClick={() => setReload((n) => n + 1)} disabled={loading}>
          Refresh
        </Button>
      </div>

      <RightRailContent>
        <section className="rail-section">
          <h2>Publishing</h2>
          <ul>
            <li>Publishing makes a story live for readers straight away.</li>
            <li>Published stories can't be edited or unpublished.</li>
            <li>Open a title to read the approved version first.</li>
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

      {!error && rows === null && <PageLoader label="Loading the publish queue…" />}

      {!error && rows !== null && !loading && rows.length === 0 && (
        <EmptyState message="Nothing waiting to be published." />
      )}

      {!error && rows !== null && (loading || rows.length > 0) && (
        <div className={loading ? 'loading-overlay' : undefined} aria-busy={loading}>
          <table className="data-table">
            <caption className="visually-hidden">Approved stories waiting to be published</caption>
            <thead>
              <tr>
                <th scope="col">Title</th>
                <th scope="col">Author</th>
                <th scope="col">Category</th>
                <th scope="col">Last updated</th>
                <th scope="col">
                  <span className="visually-hidden">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((a) => {
                const title = a.title.trim() || 'Untitled story';
                return (
                  <tr key={a.id}>
                    <td data-label="Title">
                      <div>
                        <Link to={`/editor/review/${a.id}`} className="cell-primary">
                          {title}
                        </Link>
                        {a.excerpt && <div className="cell-sub">{a.excerpt}</div>}
                      </div>
                    </td>
                    <td data-label="Author">{a.author.name}</td>
                    <td data-label="Category">{a.category?.name ?? '—'}</td>
                    <td data-label="Last updated">
                      <time dateTime={a.updatedAt}>{formatDateTime(a.updatedAt)}</time>
                    </td>
                    <td data-label="Actions">
                      <div className="row-actions">
                        <Button
                          size="sm"
                          variant="primary"
                          icon={<Globe size={16} aria-hidden="true" />}
                          aria-label={`Publish ${title}`}
                          onClick={() => {
                            setPublishError(null);
                            setPending(a);
                          }}
                        >
                          Publish
                        </Button>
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
              label="Publish queue pages"
            />
          )}
        </div>
      )}

      <ConfirmDialog
        open={!!pending}
        title="Publish article?"
        confirmLabel="Publish now"
        onConfirm={confirmPublish}
        onCancel={() => !publishing && setPending(null)}
        busy={publishing}
        error={publishError}
      >
        <p>
          “{pending?.title.trim() || 'Untitled story'}” goes live for readers straight away.
          Published stories can't be edited or unpublished.
        </p>
      </ConfirmDialog>
    </div>
  );
}
