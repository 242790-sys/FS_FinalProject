import { EyeOff, MessageSquare, Reply, RotateCcw, Trash2 } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router';
import { deleteComment, listComments, moderateComment, postComment } from '../../api/comments';
import { getErrorMessage } from '../../api/errors';
import { useAuth } from '../../context/auth';
import { useNow } from '../../hooks/useNow';
import {
  canModerate,
  commentErrorMessage,
  COMMENTS_CLOSED_MESSAGE,
  updateInTree,
} from '../../lib/comments';
import { loginPath } from '../../routes/landing';
import type { CommentDto } from '../../types';
import { Button } from '../ui/Button';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { FormError } from '../ui/Field';
import { CommentComposer } from './CommentComposer';
import { CommentBody, CommentHeader } from './CommentItem';
import './Comments.css';

const PAGE_SIZE = 10;

interface Props {
  articleId: string;
  /** Path of the story, for the "Log in" link's `next`. */
  articlePath: string;
  /** Count from the article, shown before the list loads. */
  initialCount: number;
  onCountChange?: (count: number) => void;
}

/**
 * Public comments under a story (FR-06): newest first, one level of replies,
 * delete own (confirm), editors/admins hide or restore inline. A divided list, no cards.
 */
export function CommentsSection({ articleId, articlePath, initialCount, onCountChange }: Props) {
  const { user } = useAuth();
  const now = useNow();
  const headingId = useId();
  const [comments, setComments] = useState<CommentDto[] | null>(null);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [count, setCount] = useState(initialCount);
  // Latest count for async handlers (post/delete resolve after other updates).
  const countRef = useRef(initialCount);
  const [closed, setClosed] = useState(false);
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<CommentDto | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({});
  const [moderating, setModerating] = useState<string | null>(null);

  const moderator = canModerate(user?.role);

  useEffect(() => {
    let cancelled = false;
    listComments(articleId, { page: 1, limit: PAGE_SIZE })
      .then((res) => {
        if (cancelled) return;
        setComments(res.data);
        setPage(res.meta.page);
        setTotalPages(res.meta.totalPages);
        setLoadError(null);
      })
      .catch(
        (err) =>
          !cancelled &&
          setLoadError(getErrorMessage(err, "Couldn't load comments. Try again in a moment.")),
      );
    return () => {
      cancelled = true;
    };
  }, [articleId, attempt]);

  function changeCount(delta: number) {
    // Tell the parent outside the state updater: updaters run during render, and setting
    // another component's state there triggers React's "Cannot update a component" error.
    const next = Math.max(0, countRef.current + delta);
    countRef.current = next;
    setCount(next);
    onCountChange?.(next);
  }

  async function loadMore() {
    setLoadingMore(true);
    try {
      const res = await listComments(articleId, { page: page + 1, limit: PAGE_SIZE });
      setComments((list) => {
        const seen = new Set((list ?? []).map((c) => c.id));
        return [...(list ?? []), ...res.data.filter((c) => !seen.has(c.id))];
      });
      setPage(res.meta.page);
      setTotalPages(res.meta.totalPages);
      setLoadError(null);
    } catch (err) {
      setLoadError(getErrorMessage(err, "Couldn't load more comments. Try again."));
    } finally {
      setLoadingMore(false);
    }
  }

  async function post(body: string, parentId?: string): Promise<string | null> {
    try {
      const created = await postComment(articleId, parentId ? { body, parentId } : { body });
      const comment = { ...created, replies: created.replies ?? [] };
      if (parentId) {
        setComments((list) =>
          (list ?? []).map((c) =>
            c.id === parentId ? { ...c, replies: [...(c.replies ?? []), comment] } : c,
          ),
        );
        setReplyTo(null);
      } else {
        setComments((list) => [comment, ...(list ?? [])]);
      }
      changeCount(1);
      return null;
    } catch (err) {
      const message = commentErrorMessage(err);
      if (message === COMMENTS_CLOSED_MESSAGE) setClosed(true);
      return message;
    }
  }

  async function confirmDelete() {
    if (!pendingDelete) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteComment(pendingDelete.id);
      setComments(
        (list) =>
          list &&
          updateInTree(list, pendingDelete.id, (c) => ({ ...c, state: 'DELETED', body: null })),
      );
      changeCount(-1);
      setPendingDelete(null);
    } catch (err) {
      setDeleteError(getErrorMessage(err, "Couldn't delete the comment. Try again."));
    } finally {
      setDeleting(false);
    }
  }

  async function moderate(c: CommentDto, state: 'HIDDEN' | 'VISIBLE') {
    setModerating(c.id);
    setRowErrors((e) => {
      const next = { ...e };
      delete next[c.id];
      return next;
    });
    try {
      const updated = await moderateComment(c.id, state);
      setComments(
        (list) =>
          list &&
          updateInTree(list, c.id, (old) => ({
            ...old,
            ...updated,
            state: updated?.state ?? state,
            replies: old.replies,
          })),
      );
    } catch (err) {
      setRowErrors((e) => ({
        ...e,
        [c.id]: getErrorMessage(
          err,
          state === 'HIDDEN'
            ? "Couldn't hide the comment. Try again."
            : "Couldn't restore the comment. Try again.",
        ),
      }));
    } finally {
      setModerating(null);
    }
  }

  function renderComment(c: CommentDto, isReply: boolean) {
    const own = !!user && c.author.id === user.id;
    const canDelete = c.state !== 'DELETED' && (own || moderator);
    const canReply = !isReply && !!user && !closed && c.state === 'VISIBLE';
    const replying = replyTo === c.id;
    const replies = c.replies ?? [];
    return (
      <li key={c.id} className="comment" data-state={c.state}>
        <CommentHeader comment={c} now={now} />
        <CommentBody comment={c} showHidden={moderator} />
        {(canReply || canDelete || (moderator && c.state !== 'DELETED')) && (
          <div className="comment-actions">
            {canReply && (
              <button
                type="button"
                className="comment-action"
                aria-expanded={replying}
                aria-label={`Reply to ${c.author.name}`}
                onClick={() => setReplyTo(replying ? null : c.id)}
              >
                <Reply size={16} aria-hidden="true" />
                Reply
              </button>
            )}
            {moderator && c.state === 'VISIBLE' && (
              <button
                type="button"
                className="comment-action"
                disabled={moderating === c.id}
                aria-label={`Hide comment by ${c.author.name}`}
                onClick={() => moderate(c, 'HIDDEN')}
              >
                <EyeOff size={16} aria-hidden="true" />
                Hide
              </button>
            )}
            {moderator && c.state === 'HIDDEN' && (
              <button
                type="button"
                className="comment-action"
                disabled={moderating === c.id}
                aria-label={`Restore comment by ${c.author.name}`}
                onClick={() => moderate(c, 'VISIBLE')}
              >
                <RotateCcw size={16} aria-hidden="true" />
                Restore
              </button>
            )}
            {canDelete && (
              <button
                type="button"
                className="comment-action"
                aria-label={own ? 'Delete your comment' : `Delete comment by ${c.author.name}`}
                onClick={() => {
                  setDeleteError(null);
                  setPendingDelete(c);
                }}
              >
                <Trash2 size={16} aria-hidden="true" />
                Delete
              </button>
            )}
          </div>
        )}
        {rowErrors[c.id] && <FormError>{rowErrors[c.id]}</FormError>}
        {(replies.length > 0 || replying) && (
          <div className="comment-replies">
            {replies.length > 0 && (
              <ol className="comment-list" aria-label={`Replies to ${c.author.name}`}>
                {replies.map((r) => renderComment(r, true))}
              </ol>
            )}
            {replying && (
              <CommentComposer
                label={`Reply to ${c.author.name}`}
                submitLabel="Post reply"
                autoFocus
                onSubmit={(body) => post(body, c.id)}
                onCancel={() => setReplyTo(null)}
              />
            )}
          </div>
        )}
      </li>
    );
  }

  return (
    <section className="comments" aria-labelledby={headingId}>
      <h2 id={headingId} className="comments-heading">
        <MessageSquare size={20} aria-hidden="true" className="title-icon" />
        {count > 0 ? `Comments (${count.toLocaleString()})` : 'Comments'}
      </h2>

      {closed ? (
        <p className="comments-note">{COMMENTS_CLOSED_MESSAGE}</p>
      ) : user ? (
        <CommentComposer
          label="Add a comment"
          submitLabel="Post comment"
          placeholder="What did you think?"
          onSubmit={(body) => post(body)}
        />
      ) : (
        <p className="comments-note">
          <Link to={loginPath(articlePath)}>Log in to join the conversation</Link>
        </p>
      )}

      {comments === null && !loadError && <p className="comments-note">Loading comments…</p>}
      {comments === null && loadError && (
        <>
          <FormError>{loadError}</FormError>
          <Button size="sm" onClick={() => setAttempt((n) => n + 1)}>
            Try again
          </Button>
        </>
      )}
      {comments !== null && comments.length === 0 && (
        <p className="comments-note">
          {closed || !user ? 'No comments yet.' : 'No comments yet. Start the conversation.'}
        </p>
      )}
      {comments !== null && comments.length > 0 && (
        <ol className="comment-list comment-list-top" aria-label="Comments">
          {comments.map((c) => renderComment(c, false))}
        </ol>
      )}
      {comments !== null && loadError && <FormError>{loadError}</FormError>}
      {comments !== null && page < totalPages && (
        <Button className="comments-more" onClick={loadMore} busy={loadingMore}>
          Load more comments
        </Button>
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
          {pendingDelete && user && pendingDelete.author.id === user.id
            ? 'Your comment will be replaced with “Comment deleted”. This can’t be undone.'
            : 'This comment will be replaced with “Comment deleted”. This can’t be undone.'}
        </p>
      </ConfirmDialog>
    </section>
  );
}
