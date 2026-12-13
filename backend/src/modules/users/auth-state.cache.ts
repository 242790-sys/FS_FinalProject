import { Injectable } from '@nestjs/common';
import { Role } from '../../common/enums/role.enum';

export interface AuthState {
  role: Role;
  isActive: boolean;
}

/**
 * Short-lived cache of `{ role, isActive }` per user so JwtStrategy does not hit the DB
 * on every request. Entries live at most TTL_MS and are dropped immediately when this
 * process changes a user's role or status.
 */
@Injectable()
export class AuthStateCache {
  static readonly TTL_MS = 30_000;
  private readonly entries = new Map<
    string,
    { state: AuthState; expiresAt: number }
  >();

  get(userId: string, now = Date.now()): AuthState | undefined {
    const entry = this.entries.get(userId);
    if (!entry) return undefined;
    if (entry.expiresAt <= now) {
      this.entries.delete(userId);
      return undefined;
    }
    return entry.state;
  }

  set(userId: string, state: AuthState, now = Date.now()): void {
    this.entries.set(userId, { state, expiresAt: now + AuthStateCache.TTL_MS });
  }

  invalidate(userId: string): void {
    this.entries.delete(userId);
  }

  clear(): void {
    this.entries.clear();
  }
}
