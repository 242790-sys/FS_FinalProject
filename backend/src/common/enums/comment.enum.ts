/** Mirrors the Postgres enum `comment_type` (docs/03-database.md §2). */
export enum CommentType {
  PUBLIC = 'PUBLIC',
  EDITORIAL = 'EDITORIAL',
}

/** Mirrors the Postgres enum `comment_state`. */
export enum CommentState {
  VISIBLE = 'VISIBLE',
  HIDDEN = 'HIDDEN',
  DELETED = 'DELETED',
}
