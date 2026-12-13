import { useEffect, useState, type ReactNode } from 'react';
import { listArticles, type ArticleListQuery } from '../../api/articles';
import { getErrorMessage } from '../../api/errors';
import type { ArticleSummary } from '../../types';
import { Button } from '../ui/Button';
import { EmptyState } from '../ui/EmptyState';
import { FormError } from '../ui/Field';
import { PageLoader } from '../ui/Spinner';
import { FeedItem } from './FeedItem';
import './ArticleFeed.css';

const PAGE_SIZE = 10;
const LOAD_FAILED = "Couldn't load stories. Check your connection and try again.";

interface ArticleFeedProps {
  query: Omit<ArticleListQuery, 'page' | 'limit'>;
  emptyMessage: ReactNode;
  emptyAction?: ReactNode;
  label: string;
}

/**
 * Published stories with "Load more" (docs/07 §5). Give it a `key` derived from the
 * query so a new filter starts from page 1.
 */
export function ArticleFeed({ query, emptyMessage, emptyAction, label }: ArticleFeedProps) {
  const [items, setItems] = useState<ArticleSummary[] | null>(null);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  // The query object is recreated by parents on every render; compare by value.
  const queryKey = JSON.stringify(query);

  useEffect(() => {
    let cancelled = false;
    const q = JSON.parse(queryKey) as ArticleListQuery;
    listArticles({ ...q, page, limit: PAGE_SIZE })
      .then((res) => {
        if (cancelled) return;
        setItems((prev) => {
          const base = page === 1 || !prev ? [] : prev;
          const seen = new Set(base.map((a) => a.id));
          return [...base, ...res.data.filter((a) => !seen.has(a.id))];
        });
        setTotalPages(res.meta.totalPages);
        setError(null);
      })
      .catch((err) => {
        if (!cancelled) setError(getErrorMessage(err, LOAD_FAILED));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [queryKey, page, attempt]);

  function retry() {
    setLoading(true);
    setAttempt((n) => n + 1);
  }

  if (items === null) {
    if (error) {
      return (
        <div className="feed-state">
          <FormError>{error}</FormError>
          <Button className="retry-button" onClick={retry}>
            Try again
          </Button>
        </div>
      );
    }
    return <PageLoader label="Loading stories…" />;
  }

  if (items.length === 0) return <EmptyState message={emptyMessage} action={emptyAction} />;

  return (
    <section aria-label={label} aria-busy={loading}>
      <div className="feed-list">
        {items.map((a) => (
          <FeedItem key={a.id} article={a} />
        ))}
      </div>
      {error && (
        <div className="feed-state">
          <FormError>{error}</FormError>
        </div>
      )}
      {page < totalPages && (
        <div className="feed-more">
          <Button
            busy={loading}
            onClick={() => {
              if (error) return retry();
              setLoading(true);
              setPage((p) => p + 1);
            }}
          >
            {error ? 'Try again' : 'Load more'}
          </Button>
        </div>
      )}
    </section>
  );
}
