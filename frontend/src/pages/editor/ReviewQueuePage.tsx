import { UserRoundSearch } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { getErrorMessage } from '../../api/errors';
import { getReviewQueue } from '../../api/reviews';
import { RightRailContent } from '../../components/layout/RightRail';
import { Button } from '../../components/ui/Button';
import { FormError } from '../../components/ui/Field';
import { EmptyState } from '../../components/ui/EmptyState';
import { Pagination } from '../../components/ui/Pagination';
import { PageLoader } from '../../components/ui/Spinner';
import { useNow } from '../../hooks/useNow';
import { relativeTime } from '../../lib/articles';
import { formatDateTime } from '../../lib/format';
import { waitingTime } from '../../lib/reviews';
import type { PageMeta, ReviewQueueItem } from '../../types';
import './EditorQueues.css';

const LOAD_FAILED = "Couldn't load the review queue. Check your connection and try again.";

function submittedTime(a: ReviewQueueItem): number {
  const t = Date.parse(a.submittedAt ?? a.updatedAt);
  return Number.isNaN(t) ? 0 : t;
}

/** Stories waiting for a decision, oldest submission first (docs/07 §4.3). */
export function ReviewQueuePage() {
  const now = useNow(60_000);
  const [params, setParams] = useSearchParams();
  const page = Math.max(1, Number(params.get('page')) || 1);

  const [rows, setRows] = useState<ReviewQueueItem[] | null>(null);
  const [meta, setMeta] = useState<PageMeta | null>(null);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const requestKey = `${page}:${reload}`;

  useEffect(() => {
    let cancelled = false;
    getReviewQueue({ page, limit: 20 })
      .then((res) => {
        if (cancelled) return;
        // The API already sorts oldest first; keep that order even if a page arrives unsorted.
        setRows([...res.data].sort((a, b) => submittedTime(a) - submittedTime(b)));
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
  const heading = rows === null ? 'Review queue' : `Review queue (${total})`;

  function goToPage(p: number) {
    const next = new URLSearchParams(params);
    next.set('page', String(p));
    setParams(next, { replace: true });
  }

  return (
    <div className="page">
      <title>{`${heading} · Sonder`}</title>
      <div className="page-header">
        <div>
          <h1>{heading}</h1>
          <p>Stories waiting for a decision, oldest first.</p>
        </div>
        <Button onClick={() => setReload((n) => n + 1)} disabled={loading}>
          Refresh
        </Button>
      </div>

      <RightRailContent>
        <section className="rail-section">
          <h2>How reviewing works</h2>
          <ul>
            <li>Open a story to review it. The writer is told an editor has started.</li>
            <li>Approve, approve and publish, request changes, or reject.</li>
            <li>Requesting changes or rejecting needs a note for the writer.</li>
            <li>Your own stories aren't listed. Another editor reviews them.</li>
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

      {!error && rows === null && <PageLoader label="Loading the review queue…" />}

      {!error && rows !== null && !loading && rows.length === 0 && (
        <EmptyState message="Nothing waiting for review." />
      )}

      {!error && rows !== null && (loading || rows.length > 0) && (
        <div className={loading ? 'loading-overlay' : undefined} aria-busy={loading}>
          <table className="data-table">
            <caption className="visually-hidden">Stories waiting for review, oldest first</caption>
            <thead>
              <tr>
                <th scope="col">Title</th>
                <th scope="col">Author</th>
                <th scope="col">Category</th>
                <th scope="col">Submitted</th>
                <th scope="col">Waiting</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((a) => {
                const title = a.title.trim() || 'Untitled story';
                const submitted = a.submittedAt ?? a.updatedAt;
                return (
                  <tr key={a.id}>
                    <td data-label="Title">
                      <div>
                        <Link to={`/editor/review/${a.id}`} className="cell-primary">
                          {title}
                        </Link>
                        {a.reviewingBy && (
                          <span className="cell-note queue-claim">
                            <UserRoundSearch size={14} aria-hidden="true" />
                            Being reviewed by {a.reviewingBy.name}
                          </span>
                        )}
                      </div>
                    </td>
                    <td data-label="Author">{a.author.name}</td>
                    <td data-label="Category">{a.category?.name ?? '—'}</td>
                    <td data-label="Submitted">
                      <time dateTime={submitted} title={formatDateTime(submitted)}>
                        {relativeTime(submitted, now)}
                      </time>
                    </td>
                    <td data-label="Waiting">{waitingTime(submitted, now)}</td>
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
              label="Review queue pages"
            />
          )}
        </div>
      )}
    </div>
  );
}
