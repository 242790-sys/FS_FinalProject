/** Mirrors the Postgres enum `user_role`. */
export enum Role {
  ADMIN = 'ADMIN',
  EDITOR = 'EDITOR',
  WRITER = 'WRITER',
  READER = 'READER',
}

export const ALL_ROLES: readonly Role[] = Object.values(Role);
