import { EyeOff, MessageSquare, Pencil, Reply, RotateCcw, Trash2 } from 'lucide-react';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router';
import { deleteComment, listComments, moderateComment, postComment } from '../../api/comments';
import { getErrorMessage } from '../../api/errors';
import { useAuth } from '../../context/auth';
import { useNow } from '../../hooks/useNow';
import {
  canModerate,
  commentAnchor,
  commentErrorMessage,
  COMMENTS_CLOSED_MESSAGE,
  inTree,
  linkedCommentId,
  updateInTree,
} from '../../lib/comments';
import { loginPath } from '../../routes/landing';
import type { CommentDto, CommentInput, Paginated } from '../../types';
import { Button } from '../ui/Button';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { FormError } from '../ui/Field';
import { CommentComposer } from './CommentComposer';
import { CommentBody, CommentHeader } from './CommentItem';
import './Comments.css';

const PAGE_SIZE = 10;
/** A link to one comment may need older pages: fetch bigger ones, and at most this many. */
const LINKED_PAGE_SIZE = 50;
const LINKED_MAX_PAGES = 4;

/** Adds the next page, skipping comments already listed (new posts shift the pages). */
function appendNew(list: CommentDto[], next: CommentDto[]): CommentDto[] {
  const seen = new Set(list.map((c) => c.id));
  return [...list, ...next.filter((c) => !seen.has(c.id))];
}

/** Where a section's comments live. Pass a constant, not a new object on every render. */
export interface CommentSource {
  list: (id: string, query: { page: number; limit: number }) => Promise<Paginated<CommentDto>>;
  post: (id: string, input: CommentInput) => Promise<CommentDto>;
  remove: (commentId: string) => Promise<void>;
  moderate: (commentId: string, state: 'HIDDEN' | 'VISIBLE') => Promise<CommentDto>;
  /** Left out where comments can't be edited (stories). */
  edit?: (commentId: string, body: string) => Promise<CommentDto>;
  /** The count covers visible comments only, so hiding and restoring change it. */
  countsVisibleOnly?: boolean;
}

/** Looked up on each call, not when this file loads, so tests can mock part of the API. */
const STORY_COMMENTS: CommentSource = {
  list: (id, query) => listComments(id, query),
  post: (id, input) => postComment(id, input),
  remove: (commentId) => deleteComment(commentId),
  moderate: (commentId, state) => moderateComment(commentId, state),
};

interface Props {
  /** The story, or whatever else `source` keeps comments for. */
  articleId: string;
  /** Path of the story, for the "Log in" link's `next`. */
  articlePath: string;
  /** Count from the article, shown before the list loads. */
  initialCount: number;
  onCountChange?: (count: number) => void;
  /** Default: the public comments of a story. */
  source?: CommentSource;
  /**
   * Default: site roles, as on stories. The server has the last word either way.
   * `closedNote` is what people see instead of the box when they can't comment.
   */
  rights?: { comment: boolean; moderate: boolean; closedNote: ReactNode };
}

/**
 * Public comments under a story (FR-06): newest first, one level of replies,
 * delete own (confirm), editors/admins hide or restore inline. A divided list, no cards.
 * `#comment-<id>` in the address (notifications use it) opens the list at that comment.
 */
export function CommentsSection({
  articleId,
  articlePath,
  initialCount,
  onCountChange,
  source = STORY_COMMENTS,
  rights,
}: Props) {
  const { user } = useAuth();
  const now = useNow();
  const headingId = useId();
  const location = useLocation();
  const linkedId = linkedCommentId(location.hash);
  // Changes on every click of a comment link, even one to the comment already open.
  const linkKey = linkedId ? location.key : '';
  const pageSize = linkedId ? LINKED_PAGE_SIZE : PAGE_SIZE;
  // Where to go once the list is on screen; `found` is false if that comment is gone.
  const [landing, setLanding] = useState<{ id: string; found: boolean } | null>(null);
  const sectionRef = useRef<HTMLElement>(null);
  const [comments, setComments] = useState<CommentDto[] | null>(null);
  const [page, setPage] = useState(1);
  // The size the list was loaded with, so "Load more" carries on from the same place.
  const [loadedSize, setLoadedSize] = useState(PAGE_SIZE);
  const [totalPages, setTotalPages] = useState(1);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [count, setCount] = useState(initialCount);
  // Latest count for async handlers (post/delete resolve after other updates).
  const countRef = useRef(initialCount);
  const [closed, setClosed] = useState(false);
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<CommentDto | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({});
  const [moderating, setModerating] = useState<string | null>(null);

  const moderator = rights ? rights.moderate : canModerate(user?.role);
  const mayComment = !!user && !closed && (rights?.comment ?? true);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      let res = await source.list(articleId, { page: 1, limit: pageSize });
      let list = res.data;
      while (
        !cancelled &&
        linkedId &&
        !inTree(list, linkedId) &&
        res.meta.page < Math.min(res.meta.totalPages, LINKED_MAX_PAGES)
      ) {
        res = await source.list(articleId, { page: res.meta.page + 1, limit: pageSize });
        list = appendNew(list, res.data);
      }
      if (cancelled) return;
      setComments(list);
      setPage(res.meta.page);
      setTotalPages(res.meta.totalPages);
      setLoadedSize(pageSize);
      setLoadError(null);
      setLanding(linkedId ? { id: linkedId, found: inTree(list, linkedId) } : null);
    }
    load().catch(
      (err) =>
        !cancelled &&
        setLoadError(getErrorMessage(err, "Couldn't load comments. Try again in a moment.")),
    );
    return () => {
      cancelled = true;
    };
  }, [source, articleId, attempt, linkedId, linkKey, pageSize]);

  useEffect(() => {
    if (!landing) return;
    const el = landing.found
      ? document.getElementById(commentAnchor(landing.id))
      : sectionRef.current;
    el?.scrollIntoView?.({ block: 'start' });
    // Keyboard and screen-reader users continue from the comment, not the top of the page.
    el?.focus({ preventScroll: true });
  }, [landing]);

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
      const res = await source.list(articleId, { page: page + 1, limit: loadedSize });
      setComments((list) => appendNew(list ?? [], res.data));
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
      const created = await source.post(articleId, parentId ? { body, parentId } : { body });
      const comment = { ...created, replies: created.replies ?? [] };
      // A repeated submission answers with the comment that is already listed.
      if (inTree(comments ?? [], comment.id)) {
        if (parentId) setReplyTo(null);
        return null;
      }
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

  async function saveEdit(c: CommentDto, body: string): Promise<string | null> {
    if (!source.edit) return null;
    try {
      const updated = await source.edit(c.id, body);
      setComments(
        (list) =>
          list && updateInTree(list, c.id, (old) => ({ ...old, ...updated, replies: old.replies })),
      );
      setEditing(null);
      return null;
    } catch (err) {
      return getErrorMessage(err, "Couldn't save your comment. Try again in a moment.");
    }
  }

  async function confirmDelete() {
    if (!pendingDelete) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await source.remove(pendingDelete.id);
      setComments(
        (list) =>
          list &&
          updateInTree(list, pendingDelete.id, (c) => ({ ...c, state: 'DELETED', body: null })),
      );
      if (!source.countsVisibleOnly || pendingDelete.state === 'VISIBLE') changeCount(-1);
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
      const updated = await source.moderate(c.id, state);
      if (source.countsVisibleOnly) changeCount(state === 'VISIBLE' ? 1 : -1);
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
    const canReply = !isReply && mayComment && c.state === 'VISIBLE';
    const canEdit = own && mayComment && !!source.edit && c.state === 'VISIBLE';
    const isEditing = canEdit && editing === c.id;
    const replying = replyTo === c.id;
    const replies = c.replies ?? [];
    return (
      <li
        key={c.id}
        id={commentAnchor(c.id)}
        tabIndex={-1}
        className="comment"
        data-state={c.state}
        data-linked={(landing?.found && landing.id === c.id) || undefined}
      >
        <CommentHeader comment={c} now={now} />
        {isEditing ? (
          <CommentComposer
            label="Edit your comment"
            submitLabel="Save comment"
            initialBody={c.body ?? ''}
            autoFocus
            onSubmit={(body) => saveEdit(c, body)}
            onCancel={() => setEditing(null)}
          />
        ) : (
          <CommentBody comment={c} showHidden={moderator} />
        )}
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
            {canEdit && (
              <button
                type="button"
                className="comment-action"
                aria-expanded={isEditing}
                aria-label="Edit your comment"
                onClick={() => setEditing(isEditing ? null : c.id)}
              >
                <Pencil size={16} aria-hidden="true" />
                Edit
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
    <section ref={sectionRef} tabIndex={-1} className="comments" aria-labelledby={headingId}>
      <h2 id={headingId} className="comments-heading">
        <MessageSquare size={20} aria-hidden="true" className="title-icon" />
        {count > 0 ? `Comments (${count.toLocaleString()})` : 'Comments'}
      </h2>

      {closed ? (
        <p className="comments-note">{COMMENTS_CLOSED_MESSAGE}</p>
      ) : user && !mayComment ? (
        <p className="comments-note">{rights?.closedNote}</p>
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
          {!mayComment ? 'No comments yet.' : 'No comments yet. Start the conversation.'}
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
