import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import {
  InjectThrottlerStorage,
  ThrottlerException,
  ThrottlerStorage,
} from '@nestjs/throttler';
import { Request } from 'express';
import { AuthUser } from '../../common/interfaces/auth-user.interface';
import { ONE_MINUTE_MS, summaryLimit } from '../../common/throttle';

/**
 * Attempts per user per minute, so repeated clicks while the provider is failing don't use
 * up its quota (the daily limits count only summaries that were written). Same approach as
 * CommentThrottleGuard.
 */
@Injectable()
export class SummaryThrottleGuard implements CanActivate {
  constructor(
    @InjectThrottlerStorage() private readonly storage: ThrottlerStorage,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const user = context
      .switchToHttp()
      .getRequest<Request & { user?: AuthUser }>().user;
    if (!user) return true;
    const record = await this.storage.increment(
      `ai-summary:${user.id}`,
      ONE_MINUTE_MS,
      summaryLimit(),
      ONE_MINUTE_MS,
      'ai-summary',
    );
    if (record.isBlocked) throw new ThrottlerException();
    return true;
  }
}
