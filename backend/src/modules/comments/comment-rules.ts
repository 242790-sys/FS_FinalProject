import { HttpStatus } from '@nestjs/common';
import { ArticleStatus } from '../../common/enums/article-status.enum';
import { CommentState, CommentType } from '../../common/enums/comment.enum';
import { Role } from '../../common/enums/role.enum';
import { AppException } from '../../common/exceptions/app.exception';
import { AuthUser } from '../../common/interfaces/auth-user.interface';

/**
 * Comment rules (FR-06, docs/03 comments). Pure functions, unit-tested directly.
 */
export const COMMENT_BODY_MAX = 2000;

/**
 * C0/C1 control characters except tab and newline, plus zero-width and bidi-override
 * characters that can hide or reorder text.
 */
const CONTROL_CHARS = new RegExp(
  '[\\u0000-\\u0008\\u000B\\u000C\\u000E-\\u001F\\u007F-\\u009F' +
    '\\u200B-\\u200F\\u202A-\\u202E\\u2060-\\u2064\\u2066-\\u2069\\uFEFF]',
  'g',
);

/**
 * Plain-text comment body: CRLF/CR → LF, control characters removed, trailing spaces on
 * each line dropped, at most one blank line in a row, trimmed. HTML is NOT stripped or
 * escaped: the body is stored and returned as text and rendered as text (docs/08 §3).
 * Non-strings are returned unchanged so the validators can reject them.
 */
export function normalizeCommentBody(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  return value
    .replace(/\r\n?/g, '\n')
    .replace(CONTROL_CHARS, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Validation problems for an already-normalised body (empty list = valid). */
export function commentBodyProblems(body: unknown): string[] {
  if (typeof body !== 'string') return ['Comment must be text.'];
  if (body.length === 0) return ['Write something before posting.'];
  if (body.length > COMMENT_BODY_MAX) {
    return [`Comments can be at most ${COMMENT_BODY_MAX} characters.`];
  }
  return [];
}

/** Only VISIBLE PUBLIC comments (top-level and replies) count in articles.comment_count. */
export function countsTowardTotal(
  type: CommentType,
  state: CommentState,
): boolean {
  return type === CommentType.PUBLIC && state === CommentState.VISIBLE;
}

/** Change to articles.comment_count when a comment moves from one state to another. */
export function commentCountDelta(
  type: CommentType,
  from: CommentState | null,
  to: CommentState,
): number {
  const before = from !== null && countsTowardTotal(type, from) ? 1 : 0;
  const after = countsTowardTotal(type, to) ? 1 : 0;
  return after - before;
}

/** Who may read and write an article's EDITORIAL thread: its author, editors, admins. */
export function canUseFeedback(
  actor: AuthUser,
  article: { authorId: string },
): boolean {
  return (
    article.authorId === actor.id ||
    actor.role === Role.EDITOR ||
    actor.role === Role.ADMIN
  );
}

export function isModerator(actor: AuthUser): boolean {
  return actor.role === Role.EDITOR || actor.role === Role.ADMIN;
}

/** Own comment, or any comment for editors and admins. */
export function canDeleteComment(
  actor: AuthUser,
  comment: { authorId: string },
): boolean {
  return comment.authorId === actor.id || isModerator(actor);
}

/**
 * A reply must answer a top-level, non-deleted comment of the same article and type.
 * Returns the reason it is invalid, or null.
 */
export function parentProblem(
  parent: {
    articleId: string;
    parentId: string | null;
    type: CommentType;
    state: CommentState;
  } | null,
  articleId: string,
  type: CommentType,
): string | null {
  if (!parent) return 'The comment you are replying to does not exist.';
  if (parent.articleId !== articleId || parent.type !== type) {
    return 'The comment you are replying to belongs to a different thread.';
  }
  if (parent.parentId !== null) {
    return 'Replies go one level deep. Reply to the original comment instead.';
  }
  if (parent.state !== CommentState.VISIBLE) {
    return 'That comment was removed, so it can no longer be answered.';
  }
  return null;
}

export function commentNotFound(): AppException {
  return new AppException(
    HttpStatus.NOT_FOUND,
    'NOT_FOUND',
    'Comment not found.',
  );
}

export function commentsClosed(status: ArticleStatus): AppException {
  return new AppException(
    HttpStatus.CONFLICT,
    'COMMENTS_CLOSED',
    status === ArticleStatus.PUBLISHED
      ? 'Comments are closed on this article.'
      : 'Comments open once the article is published.',
  );
}

export function invalidParent(message: string): AppException {
  return new AppException(HttpStatus.BAD_REQUEST, 'INVALID_PARENT', message, [
    { field: 'parentId', message },
  ]);
}
