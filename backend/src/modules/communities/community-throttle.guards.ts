import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import {
  InjectThrottlerStorage,
  ThrottlerException,
  ThrottlerStorage,
} from '@nestjs/throttler';
import { Request } from 'express';
import { AuthUser } from '../../common/interfaces/auth-user.interface';
import {
  communityCommentLimit,
  communityJoinLimit,
  communityPostLimit,
  ONE_MINUTE_MS,
} from '../../common/throttle';

/** Requests per user per minute. Same approach as CommentThrottleGuard. */
abstract class PerUserThrottle implements CanActivate {
  protected abstract readonly key: string;
  protected abstract limit(): number;

  constructor(
    @InjectThrottlerStorage() private readonly storage: ThrottlerStorage,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const user = context
      .switchToHttp()
      .getRequest<Request & { user?: AuthUser }>().user;
    if (!user) return true;
    const record = await this.storage.increment(
      `${this.key}:${user.id}`,
      ONE_MINUTE_MS,
      this.limit(),
      ONE_MINUTE_MS,
      this.key,
    );
    if (record.isBlocked) throw new ThrottlerException();
    return true;
  }
}

@Injectable()
export class JoinThrottleGuard extends PerUserThrottle {
  protected readonly key = 'community-join';
  protected readonly limit = communityJoinLimit;
}

@Injectable()
export class PostThrottleGuard extends PerUserThrottle {
  protected readonly key = 'community-post';
  protected readonly limit = communityPostLimit;
}

@Injectable()
export class CommunityCommentThrottleGuard extends PerUserThrottle {
  protected readonly key = 'community-comment';
  protected readonly limit = communityCommentLimit;
}
