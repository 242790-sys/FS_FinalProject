import {
  CanActivate,
  ExecutionContext,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import { Request } from 'express';
import { AppException } from '../../common/exceptions/app.exception';
import { AuthUser } from '../../common/interfaces/auth-user.interface';

/**
 * For @OptionalAuth() routes whose answer depends on who asks. @OptionalAuth() treats an
 * expired token as a visitor; here that would tell members they haven't joined, so they get
 * a 401 and the client renews the session and asks again. No token is still a visitor.
 */
@Injectable()
export class ExpiredLoginGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context
      .switchToHttp()
      .getRequest<Request & { user?: AuthUser }>();
    if (req.user || !req.headers.authorization?.startsWith('Bearer ')) {
      return true;
    }
    throw new AppException(
      HttpStatus.UNAUTHORIZED,
      'TOKEN_EXPIRED',
      'Your session has expired. Please log in again.',
    );
  }
}
