import { HttpException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { randomUUID } from 'crypto';
import { DataSource, Repository } from 'typeorm';
import { Role } from '../../common/enums/role.enum';
import { BCRYPT_ROUNDS } from '../../common/security/password';
import { ActivityLogService } from '../activity-logs/activity-logs.service';
import { User } from '../users/entities/user.entity';
import { AuthService } from './auth.service';
import { hashRefreshToken } from './refresh-token';

/** Minimal in-memory stand-in for Repository<User>. */
class FakeUserRepo {
  rows: User[] = [];

  private matches(row: User, where: Partial<User>): boolean {
    return Object.entries(where).every(([k, v]) => {
      const actual = row[k as keyof User];
      return k === 'email' && typeof v === 'string'
        ? String(actual).toLowerCase() === v.toLowerCase()
        : actual === v;
    });
  }

  findOne({ where }: { where: Partial<User> }): Promise<User | null> {
    const row = this.rows.find((r) => this.matches(r, where));
    return Promise.resolve(row ? { ...row } : null);
  }

  exists({ where }: { where: Partial<User> }): Promise<boolean> {
    return Promise.resolve(this.rows.some((r) => this.matches(r, where)));
  }

  update(
    where: Partial<User>,
    patch: Partial<User>,
  ): Promise<{ affected: number }> {
    const targets = this.rows.filter((r) => this.matches(r, where));
    targets.forEach((r) => Object.assign(r, patch));
    return Promise.resolve({ affected: targets.length });
  }

  create(data: Partial<User>): User {
    return {
      id: randomUUID(),
      bio: null,
      avatarUrl: null,
      isActive: true,
      refreshTokenHash: null,
      lastLoginAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      ...data,
    } as User;
  }

  save(user: User): Promise<User> {
    this.rows.push({ ...user });
    return Promise.resolve(user);
  }
}

const REFRESH_SECRET = 'unit-test-refresh-secret-unit-test-refresh';

function errorOf(
  promise: Promise<unknown>,
): Promise<{ status: number; code: string; message: string }> {
  return promise.then(
    () => {
      throw new Error('expected rejection');
    },
    (e: unknown) => {
      if (!(e instanceof HttpException)) throw e;
      const body = e.getResponse() as { error: string; message: string };
      return { status: e.getStatus(), code: body.error, message: body.message };
    },
  );
}

describe('AuthService', () => {
  let repo: FakeUserRepo;
  let service: AuthService;
  let record: jest.Mock;
  const jwt = new JwtService({
    secret: 'unit-test-access-secret',
    signOptions: { expiresIn: 900 },
  });

  beforeEach(() => {
    repo = new FakeUserRepo();
    record = jest.fn().mockResolvedValue({});
    const dataSource = {
      transaction: (cb: (m: unknown) => Promise<unknown>) =>
        cb({ getRepository: () => repo }),
    } as unknown as DataSource;
    const config = {
      get: (key: string) =>
        key === 'auth'
          ? {
              accessSecret: 'unit-test-access-secret',
              accessTtlSeconds: 900,
              refreshSecret: REFRESH_SECRET,
              refreshTtlMs: 7 * 86_400_000,
            }
          : undefined,
    } as unknown as ConfigService;
    service = new AuthService(
      repo as unknown as Repository<User>,
      dataSource,
      jwt,
      config as never,
      {
        record,
        hashIp: (ip?: string) => (ip ? `hash:${ip}` : null),
      } as unknown as ActivityLogService,
    );
  });

  async function registerAndLogin(
    email = 'wren@example.com',
    password = 'abcdefg1',
  ) {
    await service.register({ name: 'Wren', email, password });
    return service.login({ email, password });
  }

  describe('register', () => {
    it('hashes the password with bcrypt cost 12 and never returns it', async () => {
      const user = await service.register({
        name: ' Wren ',
        email: 'Wren@Example.com',
        password: 'abcdefg1',
      });
      const stored = repo.rows[0];
      expect(stored.passwordHash).not.toBe('abcdefg1');
      expect(bcrypt.getRounds(stored.passwordHash)).toBe(BCRYPT_ROUNDS);
      expect(BCRYPT_ROUNDS).toBe(12);
      expect(await bcrypt.compare('abcdefg1', stored.passwordHash)).toBe(true);
      expect(user).not.toHaveProperty('passwordHash');
      expect(user).not.toHaveProperty('refreshTokenHash');
      expect(user).toMatchObject({
        name: 'Wren',
        email: 'wren@example.com',
        role: Role.READER,
      });
      expect(record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'USER_REGISTERED',
          entityId: user.id,
        }),
        expect.anything(),
      );
    });

    it('honours WRITER role', async () => {
      const user = await service.register({
        name: 'W',
        email: 'w@example.com',
        password: 'abcdefg1',
        role: Role.WRITER,
      });
      expect(user.role).toBe(Role.WRITER);
    });

    it('rejects a duplicate email (case-insensitive) with 409 EMAIL_TAKEN', async () => {
      await service.register({
        name: 'A',
        email: 'a@example.com',
        password: 'abcdefg1',
      });
      const err = await errorOf(
        service.register({
          name: 'B',
          email: 'A@EXAMPLE.com',
          password: 'abcdefg1',
        }),
      );
      expect(err).toMatchObject({ status: 409, code: 'EMAIL_TAKEN' });
    });
  });

  describe('login', () => {
    it('returns an access token with {sub, role} and stores only a hash of the refresh token', async () => {
      const session = await registerAndLogin();
      const payload = await jwt.verifyAsync<{ sub: string; role: string }>(
        session.accessToken,
      );
      expect(payload.sub).toBe(session.user.id);
      expect(payload.role).toBe(Role.READER);

      const stored = repo.rows[0];
      expect(stored.refreshTokenHash).toBe(
        hashRefreshToken(session.refreshToken, REFRESH_SECRET),
      );
      expect(stored.refreshTokenHash).not.toContain(session.refreshToken);
      expect(stored.lastLoginAt).toBeInstanceOf(Date);
      expect(record).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'USER_LOGIN' }),
      );
    });

    it('uses the same generic 401 for unknown email and wrong password', async () => {
      await service.register({
        name: 'A',
        email: 'a@example.com',
        password: 'abcdefg1',
      });
      const wrongPw = await errorOf(
        service.login({ email: 'a@example.com', password: 'wrong123' }),
      );
      const unknown = await errorOf(
        service.login({ email: 'nobody@example.com', password: 'abcdefg1' }),
      );
      expect(wrongPw).toEqual(unknown);
      expect(wrongPw).toMatchObject({
        status: 401,
        code: 'INVALID_CREDENTIALS',
      });
    });

    it('logs failed logins without the typed email or password', async () => {
      await service.register({
        name: 'A',
        email: 'a@example.com',
        password: 'abcdefg1',
      });
      await errorOf(
        service.login(
          { email: 'a@example.com', password: 'wrong123' },
          '10.0.0.1',
        ),
      );
      await errorOf(
        service.login({ email: 'nobody@example.com', password: 'secret99' }),
      );
      const failures = record.mock.calls
        .map((c) => c[0] as Record<string, unknown>)
        .filter((c) => c.action === 'USER_LOGIN_FAILED');
      expect(failures).toEqual([
        expect.objectContaining({
          actorId: repo.rows[0].id,
          entityId: repo.rows[0].id,
          metadata: { reason: 'WRONG_PASSWORD' },
          ipHash: 'hash:10.0.0.1',
        }),
        expect.objectContaining({
          actorId: null,
          entityId: null,
          metadata: { reason: 'UNKNOWN_EMAIL' },
        }),
      ]);
      const serialized = JSON.stringify(failures);
      for (const secret of ['wrong123', 'secret99', 'nobody@example.com']) {
        expect(serialized).not.toContain(secret);
      }
    });

    it('rejects an inactive user with 403 ACCOUNT_DEACTIVATED', async () => {
      await service.register({
        name: 'A',
        email: 'a@example.com',
        password: 'abcdefg1',
      });
      repo.rows[0].isActive = false;
      const err = await errorOf(
        service.login({ email: 'a@example.com', password: 'abcdefg1' }),
      );
      expect(err).toMatchObject({ status: 403, code: 'ACCOUNT_DEACTIVATED' });
    });
  });

  describe('refresh', () => {
    it('rotates the refresh token and rejects the old one', async () => {
      const first = await registerAndLogin();
      const second = await service.refresh(first.refreshToken);

      expect(second.refreshToken).not.toBe(first.refreshToken);
      expect(second.user.id).toBe(first.user.id);
      expect(repo.rows[0].refreshTokenHash).toBe(
        hashRefreshToken(second.refreshToken, REFRESH_SECRET),
      );

      const reused = await errorOf(service.refresh(first.refreshToken));
      expect(reused).toMatchObject({
        status: 401,
        code: 'INVALID_REFRESH_TOKEN',
      });

      // The new one still works.
      await expect(
        service.refresh(second.refreshToken),
      ).resolves.toHaveProperty('accessToken');
    });

    it('rejects malformed, tampered and expired tokens', async () => {
      const session = await registerAndLogin();
      for (const bad of [
        undefined,
        '',
        'garbage',
        session.refreshToken + 'x',
      ]) {
        expect(await errorOf(service.refresh(bad))).toMatchObject({
          status: 401,
        });
      }
      const [id, exp, rand] = session.refreshToken.split('.');
      const tampered = `${id}.${Number(exp) + 1000}.${rand}`;
      expect(await errorOf(service.refresh(tampered))).toMatchObject({
        status: 401,
      });

      const expired = `${id}.${Date.now() - 1000}.${rand}`;
      repo.rows[0].refreshTokenHash = hashRefreshToken(expired, REFRESH_SECRET);
      expect(await errorOf(service.refresh(expired))).toMatchObject({
        status: 401,
      });
    });

    it('rejects refresh for a deactivated user and clears the stored hash', async () => {
      const session = await registerAndLogin();
      repo.rows[0].isActive = false;
      const err = await errorOf(service.refresh(session.refreshToken));
      expect(err).toMatchObject({ status: 403, code: 'ACCOUNT_DEACTIVATED' });
      expect(repo.rows[0].refreshTokenHash).toBeNull();
    });

    it('stops working after logout', async () => {
      const session = await registerAndLogin();
      await service.logout(session.user.id);
      expect(repo.rows[0].refreshTokenHash).toBeNull();
      expect(
        await errorOf(service.refresh(session.refreshToken)),
      ).toMatchObject({ status: 401 });
    });
  });
});
