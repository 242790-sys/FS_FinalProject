import { EyeOff, RotateCcw, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { deleteComment, listModerationComments, moderateComment } from '../../api/comments';
import { getErrorMessage } from '../../api/errors';
import { CommentBody, CommentHeader } from '../../components/comments/CommentItem';
import { RightRailContent } from '../../components/layout/RightRail';
import { Button } from '../../components/ui/Button';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { FormError } from '../../components/ui/Field';
import { EmptyState } from '../../components/ui/EmptyState';
import { Pagination } from '../../components/ui/Pagination';
import { PageLoader } from '../../components/ui/Spinner';
import { TabNav } from '../../components/ui/TabNav';
import { useToast } from '../../components/ui/toast-context';
import { useNow } from '../../hooks/useNow';
import type { CommentState, ModerationComment, PageMeta } from '../../types';
import '../../components/comments/Comments.css';
import './ModerationPage.css';

const LIMIT = 20;
const LOAD_FAILED = "Couldn't load comments. Check your connection and try again.";

const FILTERS: { key: string; label: string; state?: CommentState }[] = [
  { key: 'all', label: 'All' },
  { key: 'visible', label: 'Visible', state: 'VISIBLE' },
  { key: 'hidden', label: 'Hidden', state: 'HIDDEN' },
  { key: 'deleted', label: 'Deleted', state: 'DELETED' },
];

const STATE_LABELS: Record<CommentState, string> = {
  VISIBLE: 'Visible',
  HIDDEN: 'Hidden',
  DELETED: 'Deleted',
};

/** Recent public comments with Hide / Restore / Delete (docs/07 §4.3, FR-06.4). */
export default function ModerationPage() {
  const toast = useToast();
  const now = useNow();
  const [params, setParams] = useSearchParams();
  const filter = FILTERS.find((f) => f.key === params.get('state')) ?? FILTERS[0];
  const page = Math.max(1, Number(params.get('page')) || 1);

  const [rows, setRows] = useState<ModerationComment[] | null>(null);
  const [meta, setMeta] = useState<PageMeta | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const requestKey = `${filter.key}:${page}:${reload}`;

  const [busyId, setBusyId] = useState<string | null>(null);
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({});
  const [pendingDelete, setPendingDelete] = useState<ModerationComment | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    listModerationComments({ state: filter.state, page, limit: LIMIT })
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
    // requestKey is derived from these
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter.key, page, reload]);

  const loading = loadedKey !== requestKey;

  function goToPage(p: number) {
    const next = new URLSearchParams(params);
    next.set('page', String(p));
    setParams(next, { replace: true });
  }

  function replaceRow(id: string, update: Partial<ModerationComment>) {
    setRows((list) => list?.map((r) => (r.id === id ? { ...r, ...update } : r)) ?? list);
  }

  function clearRowError(id: string) {
    setRowErrors((e) => {
      const next = { ...e };
      delete next[id];
      return next;
    });
  }

  async function moderate(row: ModerationComment, state: 'HIDDEN' | 'VISIBLE') {
    setBusyId(row.id);
    clearRowError(row.id);
    try {
      const updated = await moderateComment(row.id, state);
      replaceRow(row.id, {
        state: updated?.state ?? state,
        body: updated && 'body' in updated ? updated.body : row.body,
        updatedAt: updated?.updatedAt ?? row.updatedAt,
      });
      toast(state === 'HIDDEN' ? 'Comment hidden' : 'Comment restored');
    } catch (err) {
      setRowErrors((e) => ({
        ...e,
        [row.id]: getErrorMessage(
          err,
          state === 'HIDDEN'
            ? "Couldn't hide the comment. Try again."
            : "Couldn't restore the comment. Try again.",
        ),
      }));
    } finally {
      setBusyId(null);
    }
  }

  async function confirmDelete() {
    if (!pendingDelete) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteComment(pendingDelete.id);
      replaceRow(pendingDelete.id, { state: 'DELETED', body: null });
      setPendingDelete(null);
      toast('Comment deleted');
    } catch (err) {
      setDeleteError(getErrorMessage(err, "Couldn't delete the comment. Try again."));
    } finally {
      setDeleting(false);
    }
  }

  const total = meta?.total ?? rows?.length ?? 0;
  const heading = rows === null ? 'Moderation' : `Moderation (${total})`;

  return (
    <div className="page moderation-page">
      <title>{`${heading} · Sonder`}</title>
      <div className="page-header">
        <div>
          <h1>{heading}</h1>
          <p>Recent comments on published stories, newest first.</p>
        </div>
        <Button onClick={() => setReload((n) => n + 1)} disabled={loading}>
          Refresh
        </Button>
      </div>

      <RightRailContent>
        <section className="rail-section">
          <h2>Moderation</h2>
          <ul>
            <li>Hide a comment to replace it with “Removed by a moderator”. You can restore it.</li>
            <li>Delete removes it for good and shows “Comment deleted”.</li>
            <li>Every hide and restore is recorded in the activity log.</li>
          </ul>
        </section>
      </RightRailContent>

      <TabNav
        label="Filter comments"
        current={filter.key}
        items={FILTERS.map((f) => ({
          key: f.key,
          label: f.label,
          to: f.key === 'all' ? '/editor/moderation' : `/editor/moderation?state=${f.key}`,
        }))}
      />

      {error && !loading && (
        <div className="table-state">
          <FormError>{error}</FormError>
          <Button className="retry-button" onClick={() => setReload((n) => n + 1)}>
            Try again
          </Button>
        </div>
      )}

      {!error && rows === null && <PageLoader label="Loading comments…" />}

      {!error && rows !== null && !loading && rows.length === 0 && (
        <EmptyState
          message={filter.state ? `No ${filter.label.toLowerCase()} comments.` : 'No comments yet.'}
        />
      )}

      {!error && rows !== null && (loading || rows.length > 0) && (
        <div className={loading ? 'loading-overlay' : undefined} aria-busy={loading}>
          <ol className="comment-list moderation-list" aria-label="Comments">
            {rows.map((row) => {
              const title = row.article?.title?.trim() || 'Untitled story';
              const busy = busyId === row.id;
              return (
                <li key={row.id} className="comment moderation-row" data-state={row.state}>
                  <p className="moderation-article">
                    On{' '}
                    {row.article?.slug ? (
                      <Link to={`/article/${row.article.slug}`}>{title}</Link>
                    ) : (
                      <span>{title}</span>
                    )}
                    <span aria-hidden="true"> · </span>
                    <span className="moderation-state">{STATE_LABELS[row.state]}</span>
                    {row.parentId && (
                      <>
                        <span aria-hidden="true"> · </span>
                        Reply
                      </>
                    )}
                  </p>
                  <CommentHeader comment={row} now={now} />
                  <CommentBody comment={row} showHidden />
                  {row.state !== 'DELETED' && (
                    <div className="comment-actions">
                      {row.state === 'VISIBLE' ? (
                        <Button
                          size="sm"
                          icon={<EyeOff size={16} aria-hidden="true" />}
                          busy={busy}
                          aria-label={`Hide comment by ${row.author.name}`}
                          onClick={() => moderate(row, 'HIDDEN')}
                        >
                          Hide
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          icon={<RotateCcw size={16} aria-hidden="true" />}
                          busy={busy}
                          aria-label={`Restore comment by ${row.author.name}`}
                          onClick={() => moderate(row, 'VISIBLE')}
                        >
                          Restore
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="danger"
                        icon={<Trash2 size={16} aria-hidden="true" />}
                        disabled={busy}
                        aria-label={`Delete comment by ${row.author.name}`}
                        onClick={() => {
                          setDeleteError(null);
                          setPendingDelete(row);
                        }}
                      >
                        Delete
                      </Button>
                    </div>
                  )}
                  {rowErrors[row.id] && <FormError>{rowErrors[row.id]}</FormError>}
                </li>
              );
            })}
          </ol>
          {meta && meta.totalPages > 1 && (
            <Pagination
              page={meta.page}
              totalPages={meta.totalPages}
              total={meta.total}
              limit={meta.limit}
              onPageChange={goToPage}
              label="Comment pages"
            />
          )}
        </div>
      )}

      <ConfirmDialog
        open={!!pendingDelete}
        title="Delete comment?"
        confirmLabel="Delete comment"
        busy={deleting}
        error={deleteError}
        onCancel={() => setPendingDelete(null)}
        onConfirm={confirmDelete}
      >
        <p>
          {pendingDelete
            ? `The comment by ${pendingDelete.author.name} will be replaced with “Comment deleted”. This can’t be undone.`
            : ''}
        </p>
      </ConfirmDialog>
    </div>
  );
}
