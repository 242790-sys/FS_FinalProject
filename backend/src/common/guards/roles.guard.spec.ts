import { ExecutionContext, HttpException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Role } from '../enums/role.enum';
import { AuthUser } from '../interfaces/auth-user.interface';
import { RolesGuard } from './roles.guard';

function contextFor(user: AuthUser | undefined): ExecutionContext {
  return {
    getHandler: () => function handler() {},
    getClass: () => class Controller {},
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  } as unknown as ExecutionContext;
}

function statusOf(fn: () => unknown): number | undefined {
  try {
    fn();
    return undefined;
  } catch (e) {
    return e instanceof HttpException ? e.getStatus() : -1;
  }
}

describe('RolesGuard', () => {
  let reflector: Reflector;
  let guard: RolesGuard;

  beforeEach(() => {
    reflector = new Reflector();
    guard = new RolesGuard(reflector);
  });

  it('allows any authenticated user when no roles are declared', () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(undefined);
    expect(guard.canActivate(contextFor({ id: 'u', role: Role.READER }))).toBe(
      true,
    );
  });

  it('allows a user whose role is listed', () => {
    jest
      .spyOn(reflector, 'getAllAndOverride')
      .mockReturnValue([Role.ADMIN, Role.EDITOR]);
    expect(guard.canActivate(contextFor({ id: 'u', role: Role.EDITOR }))).toBe(
      true,
    );
  });

  it.each([Role.READER, Role.WRITER, Role.EDITOR])(
    'rejects %s on an admin-only route with 403',
    (role) => {
      jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue([Role.ADMIN]);
      expect(
        statusOf(() => guard.canActivate(contextFor({ id: 'u', role }))),
      ).toBe(403);
    },
  );

  it('rejects a missing user with 401', () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue([Role.ADMIN]);
    expect(statusOf(() => guard.canActivate(contextFor(undefined)))).toBe(401);
  });
});
