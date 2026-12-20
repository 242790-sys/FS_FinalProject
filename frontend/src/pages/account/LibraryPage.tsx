import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { listBookmarks } from '../../api/bookmarks';
import { getErrorMessage } from '../../api/errors';
import { FeedItem } from '../../components/articles/FeedItem';
import { SaveButton } from '../../components/articles/SaveButton';
import { Button, ButtonLink } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/EmptyState';
import { FormError } from '../../components/ui/Field';
import { Pagination } from '../../components/ui/Pagination';
import { PageLoader } from '../../components/ui/Spinner';
import type { ArticleSummary, Paginated } from '../../types';

const PAGE_SIZE = 10;
const LOAD_FAILED = "Couldn't load your Library. Check your connection and try again.";

/**
 * The reader's saved stories, last saved first (docs/07 §4.1). A story removed here stays on
 * screen with a "Save" button until the list reloads, so a mis-click is easy to undo.
 */
export default function LibraryPage() {
  const [params, setParams] = useSearchParams();
  const page = Math.max(1, Math.floor(Number(params.get('page'))) || 1);
  const [attempt, setAttempt] = useState(0);
  const requestKey = `${page}:${attempt}`;
  const [result, setResult] = useState<{
    key: string;
    list?: Paginated<ArticleSummary>;
    error?: string;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    listBookmarks({ page, limit: PAGE_SIZE })
      .then((list) => {
        if (cancelled) return;
        // Past the end, e.g. after removing the last story on the last page.
        if (list.data.length === 0 && list.meta.totalPages > 0 && page > list.meta.totalPages) {
          setParams({ page: String(list.meta.totalPages) }, { replace: true });
          return;
        }
        setResult({ key: requestKey, list });
      })
      .catch((err) => {
        if (!cancelled) setResult({ key: requestKey, error: getErrorMessage(err, LOAD_FAILED) });
      });
    return () => {
      cancelled = true;
    };
  }, [page, requestKey, setParams]);

  const loading = result?.key !== requestKey;
  const list = result?.list;

  let content;
  if (result?.error && !loading) {
    content = (
      <div className="table-state">
        <FormError>{result.error}</FormError>
        <Button className="retry-button" onClick={() => setAttempt((n) => n + 1)}>
          Try again
        </Button>
      </div>
    );
  } else if (!list) {
    content = <PageLoader label="Loading your Library…" />;
  } else if (list.data.length === 0) {
    content = (
      <EmptyState
        message="No saved stories yet. Choose Save on a story to keep it here."
        action={<ButtonLink to="/">Find a story</ButtonLink>}
      />
    );
  } else {
    content = (
      <section
        aria-label="Saved stories"
        aria-busy={loading}
        className={loading ? 'loading-overlay' : undefined}
      >
        {list.data.map((a) => (
          <FeedItem
            key={a.id}
            article={a}
            action={
              <SaveButton
                articleId={a.id}
                articlePath={`/article/${a.slug}`}
                saved
                title={a.title}
              />
            }
          />
        ))}
        {list.meta.totalPages > 1 && (
          <Pagination
            page={list.meta.page}
            totalPages={list.meta.totalPages}
            total={list.meta.total}
            limit={list.meta.limit}
            onPageChange={(p) => setParams({ page: String(p) })}
            label="Library pages"
          />
        )}
      </section>
    );
  }

  return (
    <div className="page">
      <title>Library · Sonder</title>
      <div className="page-header">
        <div>
          <h1>Library</h1>
          <p>Stories you saved. Only you can see this list.</p>
        </div>
      </div>
      {content}
    </div>
  );
}
