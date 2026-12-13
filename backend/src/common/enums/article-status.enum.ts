/** Mirrors the Postgres enum `article_status` (docs/05-editorial-workflow.md). */
export enum ArticleStatus {
  DRAFT = 'DRAFT',
  UNDER_REVIEW = 'UNDER_REVIEW',
  CHANGES_REQUESTED = 'CHANGES_REQUESTED',
  APPROVED = 'APPROVED',
  PUBLISHED = 'PUBLISHED',
  REJECTED = 'REJECTED',
}

export const ALL_ARTICLE_STATUSES: readonly ArticleStatus[] =
  Object.values(ArticleStatus);
