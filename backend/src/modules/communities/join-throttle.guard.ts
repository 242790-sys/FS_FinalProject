import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import {
  InjectThrottlerStorage,
  ThrottlerException,
  ThrottlerStorage,
} from '@nestjs/throttler';
import { Request } from 'express';
import { AuthUser } from '../../common/interfaces/auth-user.interface';
import { communityJoinLimit, ONE_MINUTE_MS } from '../../common/throttle';

/** Joins per user per minute. Same approach as CommentThrottleGuard. */
@Injectable()
export class JoinThrottleGuard implements CanActivate {
  constructor(
    @InjectThrottlerStorage() private readonly storage: ThrottlerStorage,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const user = context
      .switchToHttp()
      .getRequest<Request & { user?: AuthUser }>().user;
    if (!user) return true;
    const record = await this.storage.increment(
      `community-join:${user.id}`,
      ONE_MINUTE_MS,
      communityJoinLimit(),
      ONE_MINUTE_MS,
      'community-join',
    );
    if (record.isBlocked) throw new ThrottlerException();
    return true;
  }
}
