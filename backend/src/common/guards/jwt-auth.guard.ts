import { ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthGuard } from '@nestjs/passport';
import { TokenExpiredError } from '@nestjs/jwt';
import { Request } from 'express';
import { OPTIONAL_AUTH_KEY } from '../decorators/optional-auth.decorator';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { AppException } from '../exceptions/app.exception';

/** Global guard: every route needs a valid access token unless marked @Public(). */
@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  constructor(private readonly reflector: Reflector) {
    super();
  }

  override canActivate(context: ExecutionContext) {
    const targets = [context.getHandler(), context.getClass()];
    const isPublic = this.reflector.getAllAndOverride<boolean>(
      IS_PUBLIC_KEY,
      targets,
    );
    if (!isPublic) return super.canActivate(context);

    const optional = this.reflector.getAllAndOverride<boolean>(
      OPTIONAL_AUTH_KEY,
      targets,
    );
    const auth = context.switchToHttp().getRequest<Request>()
      .headers.authorization;
    if (!optional || !auth?.startsWith('Bearer ')) return true;
    return this.tryAuthenticate(context);
  }

  /** @OptionalAuth(): attach the user when the token is valid, otherwise stay anonymous. */
  private async tryAuthenticate(context: ExecutionContext): Promise<boolean> {
    try {
      await super.canActivate(context);
    } catch {
      const req = context
        .switchToHttp()
        .getRequest<Request & { user?: unknown }>();
      req.user = undefined;
    }
    return true;
  }

  override handleRequest<TUser>(
    err: unknown,
    user: TUser,
    info: unknown,
  ): TUser {
    if (err instanceof Error) throw err;
    if (!user) {
      if (info instanceof TokenExpiredError) {
        throw new AppException(
          HttpStatus.UNAUTHORIZED,
          'TOKEN_EXPIRED',
          'Your session has expired. Please log in again.',
        );
      }
      throw new AppException(
        HttpStatus.UNAUTHORIZED,
        'UNAUTHORIZED',
        'Please log in to continue.',
      );
    }
    return user;
  }
}
