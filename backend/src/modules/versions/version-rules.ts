import { HttpStatus } from '@nestjs/common';
import { ArticleStatus } from '../../common/enums/article-status.enum';
import { Role } from '../../common/enums/role.enum';
import { AppException } from '../../common/exceptions/app.exception';
import { AuthUser } from '../../common/interfaces/auth-user.interface';
import {
  articleLocked,
  articleNotFound,
  canAuthorEdit,
  canViewUnpublished,
} from '../articles/article-rules';

/**
 * Why a snapshot was taken (docs/01 FR-05.1). Article creation is recorded as `SAVE` v1
 * (there is no separate CREATE reason in the schema).
 */
export const VERSION_REASONS = [
  'SAVE',
  'SUBMIT',
  'RESTORE',
  'PUBLISH',
] as const;
export type VersionReason = (typeof VERSION_REASONS)[number];

/** The content fields a snapshot holds; status is recorded but is not "content". */
export interface VersionContent {
  title: string;
  excerpt: string | null;
  bodyHtml: string;
  categoryId: string | null;
  tagSlugs: readonly string[];
}

function normalizedTags(slugs: readonly string[]): string {
  return [...new Set(slugs)].sort().join('\u0000');
}

/**
 * FR-05.1: a manual save creates a version only when title, excerpt, body, category or
 * tags differ from the latest version. Empty and null excerpts are the same; tag order
 * and duplicates do not matter. No previous version → changed.
 */
export function contentChanged(
  latest: VersionContent | null,
  next: VersionContent,
): boolean {
  if (!latest) return true;
  return (
    latest.title !== next.title ||
    (latest.excerpt || null) !== (next.excerpt || null) ||
    latest.bodyHtml !== next.bodyHtml ||
    (latest.categoryId ?? null) !== (next.categoryId ?? null) ||
    normalizedTags(latest.tagSlugs) !== normalizedTags(next.tagSlugs)
  );
}

/**
 * Who may list and open versions: the same people who may open the article itself
 * (`GET /articles/:id`): the author, admins, and editors for anything past DRAFT.
 * Everyone else gets 404 so existence does not leak.
 */
export function canViewVersions(
  actor: AuthUser,
  article: { authorId: string; status: ArticleStatus },
): boolean {
  return canViewUnpublished(actor, article);
}

/**
 * FR-05.4 restore: the author or an admin, and only while the article is editable
 * (DRAFT / CHANGES_REQUESTED) for everyone. Non-viewers 404, viewers who may not restore
 * 403 NOT_ARTICLE_AUTHOR, locked statuses 409 ARTICLE_LOCKED.
 */
export function assertCanRestore(
  actor: AuthUser,
  article: { authorId: string; status: ArticleStatus },
): void {
  const isAuthor = article.authorId === actor.id;
  if (!isAuthor && actor.role !== Role.ADMIN) {
    if (canViewVersions(actor, article)) {
      throw new AppException(
        HttpStatus.FORBIDDEN,
        'NOT_ARTICLE_AUTHOR',
        'Only the author or an admin can restore a version.',
      );
    }
    throw articleNotFound();
  }
  if (!canAuthorEdit(article.status)) throw articleLocked(article.status);
}

export function versionNotFound(): AppException {
  return new AppException(
    HttpStatus.NOT_FOUND,
    'NOT_FOUND',
    'Version not found.',
  );
}
