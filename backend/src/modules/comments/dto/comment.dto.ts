import { CommentState } from '../../../common/enums/comment.enum';
import { Comment } from '../entities/comment.entity';

export interface CommentAuthorDto {
  id: string;
  name: string;
  avatarUrl: string | null;
}

/**
 * A comment in a thread. `body` is null when the comment is HIDDEN ("Removed by a
 * moderator") or DELETED (kept only because it has replies).
 */
export interface CommentDto {
  id: string;
  body: string | null;
  state: CommentState;
  author: CommentAuthorDto;
  parentId: string | null;
  createdAt: Date;
  updatedAt: Date;
  replies: CommentDto[];
}

/** Moderation view: always carries the real body and who moderated it. */
export interface ModerationCommentDto {
  id: string;
  body: string;
  state: CommentState;
  author: CommentAuthorDto;
  parentId: string | null;
  article: { id: string; title: string; slug: string | null };
  moderatedBy: { id: string; name: string } | null;
  moderatedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

function authorOf(c: Comment): CommentAuthorDto {
  return {
    id: c.authorId,
    name: c.author?.name ?? '',
    avatarUrl: c.author?.avatarUrl ?? null,
  };
}

export function toCommentDto(c: Comment, replies: Comment[] = []): CommentDto {
  return {
    id: c.id,
    body: c.state === CommentState.VISIBLE ? c.body : null,
    state: c.state,
    author: authorOf(c),
    parentId: c.parentId ?? null,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
    replies: replies.map((r) => toCommentDto(r)),
  };
}

export function toModerationCommentDto(c: Comment): ModerationCommentDto {
  return {
    id: c.id,
    body: c.body,
    state: c.state,
    author: authorOf(c),
    parentId: c.parentId ?? null,
    article: {
      id: c.articleId,
      title: c.article?.title ?? '',
      slug: c.article?.slug ?? null,
    },
    moderatedBy: c.moderator
      ? { id: c.moderator.id, name: c.moderator.name }
      : null,
    moderatedAt: c.moderatedAt ?? null,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
  };
}
