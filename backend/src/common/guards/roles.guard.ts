import {
  CanActivate,
  ExecutionContext,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import { ROLES_KEY } from '../decorators/roles.decorator';
import { Role } from '../enums/role.enum';
import { AppException } from '../exceptions/app.exception';
import { AuthUser } from '../interfaces/auth-user.interface';

/** Allows the request only if `request.user.role` is one of the route's @Roles(). */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<Role[] | undefined>(
      ROLES_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!required || required.length === 0) return true;

    const user = context
      .switchToHttp()
      .getRequest<Request & { user?: AuthUser }>().user;
    if (!user) {
      throw new AppException(
        HttpStatus.UNAUTHORIZED,
        'UNAUTHORIZED',
        'Please log in to continue.',
      );
    }
    if (!required.includes(user.role)) {
      throw new AppException(
        HttpStatus.FORBIDDEN,
        'FORBIDDEN',
        "Your role doesn't have access to this. Ask an administrator if you need it.",
      );
    }
    return true;
  }
}
