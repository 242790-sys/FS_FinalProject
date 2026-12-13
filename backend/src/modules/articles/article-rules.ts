import { HttpStatus } from '@nestjs/common';
import { ArticleStatus } from '../../common/enums/article-status.enum';
import { Role } from '../../common/enums/role.enum';
import { AppException } from '../../common/exceptions/app.exception';
import { AuthUser } from '../../common/interfaces/auth-user.interface';

/**
 * Editing rules by status (docs/05-editorial-workflow.md §5). Pure functions so they are
 * unit-tested directly. Status *writes* (including T6) happen only in WorkflowService.
 */
export const AUTHOR_EDITABLE_STATUSES: readonly ArticleStatus[] = [
  ArticleStatus.DRAFT,
  ArticleStatus.CHANGES_REQUESTED,
];

export function canAuthorEdit(status: ArticleStatus): boolean {
  return AUTHOR_EDITABLE_STATUSES.includes(status);
}

/**
 * The status an author's content save leaves the article in (T6: CHANGES_REQUESTED → DRAFT;
 * DRAFT stays DRAFT). Informational: the write itself is WorkflowService REOPEN_ON_EDIT.
 */
export function statusAfterAuthorEdit(status: ArticleStatus): ArticleStatus {
  if (!canAuthorEdit(status)) {
    throw new Error(`Status ${status} is not editable by the author.`);
  }
  return ArticleStatus.DRAFT;
}

/** Author may delete only drafts; admins may delete in any status. */
export function canDelete(
  actor: AuthUser,
  article: { authorId: string; status: ArticleStatus },
): boolean {
  if (actor.role === Role.ADMIN) return true;
  return (
    article.authorId === actor.id && article.status === ArticleStatus.DRAFT
  );
}

/**
 * Who may open `GET /articles/:id`: the author; admins always; editors for anything
 * past DRAFT (a draft is private: "Only you can see this.").
 */
export function canViewUnpublished(
  actor: AuthUser,
  article: { authorId: string; status: ArticleStatus },
): boolean {
  if (article.authorId === actor.id) return true;
  if (actor.role === Role.ADMIN) return true;
  if (actor.role === Role.EDITOR) return article.status !== ArticleStatus.DRAFT;
  return false;
}

const LOCKED_MESSAGES: Partial<Record<ArticleStatus, string>> = {
  [ArticleStatus.UNDER_REVIEW]:
    "This article is in review. You can't edit it until the editor is done.",
  [ArticleStatus.APPROVED]:
    'This article is approved and waiting to be published, so it can no longer be edited.',
  [ArticleStatus.PUBLISHED]:
    'Published articles cannot be edited in this version of Sonder.',
  [ArticleStatus.REJECTED]:
    'This article was not accepted, so it can no longer be edited.',
};

export function articleLocked(status: ArticleStatus): AppException {
  return new AppException(
    HttpStatus.CONFLICT,
    'ARTICLE_LOCKED',
    LOCKED_MESSAGES[status] ?? 'This article can no longer be edited.',
  );
}

export function assertAuthorCanEdit(status: ArticleStatus): void {
  if (!canAuthorEdit(status)) throw articleLocked(status);
}

export function articleNotFound(): AppException {
  return new AppException(
    HttpStatus.NOT_FOUND,
    'NOT_FOUND',
    'Article not found.',
  );
}
