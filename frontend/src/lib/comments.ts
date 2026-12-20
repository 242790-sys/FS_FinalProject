import { getErrorCode, getErrorMessage, getStatus } from '../api/errors';
import type { CommentDto, CommentState, Role } from '../types';

/** FR-06.1: 1–2000 characters. */
export const COMMENT_MAX = 2000;

export const COMMENTS_CLOSED_MESSAGE = 'Comments are closed on this story.';
export const COMMENT_RATE_LIMIT_MESSAGE =
  "You're commenting too quickly. Wait a minute and try again.";
export const INVALID_PARENT_MESSAGE =
  "You can't reply to that comment any more. It may have been removed.";

export function commentProblem(body: string): string | null {
  const text = body.trim();
  if (!text) return 'Write something before you post.';
  if (text.length > COMMENT_MAX)
    return `Comments can be up to ${COMMENT_MAX.toLocaleString()} characters. Shorten it by ${(text.length - COMMENT_MAX).toLocaleString()}.`;
  return null;
}

/** Plain message for a failed post (FR-06 error codes). */
export function commentErrorMessage(err: unknown): string {
  const code = getErrorCode(err);
  if (code === 'COMMENTS_CLOSED') return COMMENTS_CLOSED_MESSAGE;
  if (getStatus(err) === 429) return COMMENT_RATE_LIMIT_MESSAGE;
  if (code === 'INVALID_PARENT') return INVALID_PARENT_MESSAGE;
  return getErrorMessage(err, "Couldn't post your comment. Try again in a moment.");
}

/** Text shown instead of the body of a hidden or deleted comment. */
export function removedText(state: CommentState): string | null {
  if (state === 'HIDDEN') return 'Removed by a moderator';
  if (state === 'DELETED') return 'Comment deleted';
  return null;
}

export function canModerate(role: Role | null | undefined): boolean {
  return role === 'EDITOR' || role === 'ADMIN';
}

const ANCHOR = 'comment-';

/** Element id of a comment; the server links notifications to `#comment-<id>`. */
export function commentAnchor(id: string): string {
  return ANCHOR + id;
}

/** The comment id in a `#comment-<id>` address, or null. */
export function linkedCommentId(hash: string): string | null {
  return hash.startsWith(`#${ANCHOR}`) ? hash.slice(ANCHOR.length + 1) || null : null;
}

export function inTree(list: CommentDto[], id: string): boolean {
  return list.some((c) => c.id === id || c.replies?.some((r) => r.id === id));
}

/** Replace one comment (top-level or reply) wherever it sits in the tree. */
export function updateInTree(
  list: CommentDto[],
  id: string,
  update: (c: CommentDto) => CommentDto,
): CommentDto[] {
  return list.map((c) => {
    if (c.id === id) return update(c);
    if (c.replies?.some((r) => r.id === id))
      return { ...c, replies: c.replies.map((r) => (r.id === id ? update(r) : r)) };
    return c;
  });
}
