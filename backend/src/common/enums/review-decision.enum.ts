/** Mirrors the Postgres enum `review_decision` (docs/03-database.md §2). */
export enum ReviewDecision {
  APPROVED = 'APPROVED',
  CHANGES_REQUESTED = 'CHANGES_REQUESTED',
  REJECTED = 'REJECTED',
}

export const ALL_REVIEW_DECISIONS: readonly ReviewDecision[] =
  Object.values(ReviewDecision);
