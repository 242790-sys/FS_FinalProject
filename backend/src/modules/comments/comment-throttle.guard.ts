import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import {
  InjectThrottlerStorage,
  ThrottlerException,
  ThrottlerStorage,
} from '@nestjs/throttler';
import { Request } from 'express';
import { AuthUser } from '../../common/interfaces/auth-user.interface';
import { commentLimit, ONE_MINUTE_MS } from '../../common/throttle';

/**
 * Rate limit for posting comments and feedback, keyed by the logged-in user rather than the
 * IP (the global ThrottlerGuard runs before authentication, so it can only see IPs). Uses the
 * throttler's shared storage. Route-level, so it runs after JwtAuthGuard has set `req.user`.
 * Over the limit → 429 TOO_MANY_REQUESTS (AllExceptionsFilter).
 */
@Injectable()
export class CommentThrottleGuard implements CanActivate {
  constructor(
    @InjectThrottlerStorage() private readonly storage: ThrottlerStorage,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const user = context
      .switchToHttp()
      .getRequest<Request & { user?: AuthUser }>().user;
    if (!user) return true;
    const limit = commentLimit();
    const record = await this.storage.increment(
      `comment-create:${user.id}`,
      ONE_MINUTE_MS,
      limit,
      ONE_MINUTE_MS,
      'comment-create',
    );
    if (record.isBlocked) throw new ThrottlerException();
    return true;
  }
}
