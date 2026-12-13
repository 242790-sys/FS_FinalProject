import { Role } from '../src/common/enums/role.enum';
import {
  API,
  createTestApp,
  expectErrorShape,
  login,
  refreshCookie,
  TestContext,
} from './utils/test-app';

describe('Auth (e2e)', () => {
  let ctx: TestContext;

  beforeAll(async () => {
    ctx = await createTestApp();
  });

  afterAll(async () => {
    await ctx?.app.close();
  });

  const strongPw = 'goodPass42';

  describe('POST /auth/register', () => {
    it('creates a READER by default and never returns hashes', async () => {
      const res = await ctx
        .http()
        .post(`${API}/auth/register`)
        .send({
          name: 'Ada Reader',
          email: 'Ada@Example.com',
          password: strongPw,
        })
        .expect(201);
      expect(res.body).toEqual({
        id: expect.any(String),
        name: 'Ada Reader',
        email: 'ada@example.com',
        role: Role.READER,
        bio: null,
        avatarUrl: null,
        isActive: true,
        createdAt: expect.any(String),
        lastLoginAt: null,
      });
      expect(JSON.stringify(res.body)).not.toMatch(
        /password|refresh|\$2[aby]\$/i,
      );
    });

    it('allows WRITER', async () => {
      const res = await ctx
        .http()
        .post(`${API}/auth/register`)
        .send({
          name: 'Wes',
          email: 'wes@example.com',
          password: strongPw,
          role: 'WRITER',
        })
        .expect(201);
      expect((res.body as { role: string }).role).toBe(Role.WRITER);
    });

    it.each(['ADMIN', 'EDITOR'])(
      'refuses self-registration as %s',
      async (role) => {
        const res = await ctx
          .http()
          .post(`${API}/auth/register`)
          .send({
            name: 'X',
            email: `x-${role}@example.com`,
            password: strongPw,
            role,
          })
          .expect(400);
        expectErrorShape(res.body, 400, 'VALIDATION_ERROR');
      },
    );

    it('rejects a duplicate email case-insensitively with 409 EMAIL_TAKEN', async () => {
      const res = await ctx
        .http()
        .post(`${API}/auth/register`)
        .send({ name: 'Ada 2', email: 'ADA@example.COM', password: strongPw })
        .expect(409);
      expectErrorShape(res.body, 409, 'EMAIL_TAKEN');
    });

    it('returns the validation error shape with field details', async () => {
      const res = await ctx
        .http()
        .post(`${API}/auth/register`)
        .send({ name: '', email: 'not-an-email', password: 'short', extra: 1 })
        .expect(400);
      expectErrorShape(res.body, 400, 'VALIDATION_ERROR');
      const fields = (res.body as { details: { field: string }[] }).details.map(
        (d) => d.field,
      );
      expect(fields).toEqual(
        expect.arrayContaining(['name', 'email', 'password', 'extra']),
      );
    });

    it('enforces the password policy (letter + digit)', async () => {
      const res = await ctx
        .http()
        .post(`${API}/auth/register`)
        .send({ name: 'P', email: 'p@example.com', password: 'onlyletters' })
        .expect(400);
      expect(
        (res.body as { details: { field: string; message: string }[] })
          .details[0],
      ).toEqual({
        field: 'password',
        message: expect.stringMatching(/digit/),
      });
    });
  });

  describe('login / me / refresh / logout', () => {
    it('logs in, sets a secure refresh cookie and returns {accessToken, user}', async () => {
      const res = await ctx
        .http()
        .post(`${API}/auth/login`)
        .send({ email: 'ada@example.com', password: strongPw })
        .expect(200);
      const body = res.body as {
        accessToken: string;
        user: { email: string; lastLoginAt: string };
      };
      expect(body.accessToken).toEqual(expect.any(String));
      expect(body.user.email).toBe('ada@example.com');
      expect(body.user.lastLoginAt).toEqual(expect.any(String));
      expect(JSON.stringify(body)).not.toMatch(
        /passwordHash|refreshTokenHash|refresh_token/,
      );

      const setCookie = ([] as string[])
        .concat(res.headers['set-cookie'] ?? [])
        .join(';');
      expect(setCookie).toMatch(/refresh_token=/);
      expect(setCookie).toMatch(/HttpOnly/i);
      expect(setCookie).toMatch(/SameSite=Strict/i);
      expect(setCookie).toMatch(/Path=\/api\/v1\/auth/);
    });

    it('uses one generic message for unknown email and wrong password', async () => {
      const wrong = await ctx
        .http()
        .post(`${API}/auth/login`)
        .send({ email: 'ada@example.com', password: 'wrongPass1' })
        .expect(401);
      const unknown = await ctx
        .http()
        .post(`${API}/auth/login`)
        .send({ email: 'ghost@example.com', password: 'wrongPass1' })
        .expect(401);
      expectErrorShape(wrong.body, 401, 'INVALID_CREDENTIALS');
      expect((wrong.body as { message: string }).message).toBe(
        (unknown.body as { message: string }).message,
      );
    });

    it('GET /auth/me needs a token', async () => {
      const res = await ctx.http().get(`${API}/auth/me`).expect(401);
      expectErrorShape(res.body, 401, 'UNAUTHORIZED');
      await ctx
        .http()
        .get(`${API}/auth/me`)
        .set('Authorization', 'Bearer not.a.jwt')
        .expect(401);
    });

    it('full session: me → refresh (rotates) → logout → refresh fails', async () => {
      const session = await login(ctx, 'ada@example.com', strongPw);

      const me = await ctx
        .http()
        .get(`${API}/auth/me`)
        .set('Authorization', `Bearer ${session.accessToken}`)
        .expect(200);
      expect((me.body as { email: string }).email).toBe('ada@example.com');

      const refreshed = await ctx
        .http()
        .post(`${API}/auth/refresh`)
        .set('Cookie', session.cookie)
        .expect(200);
      const refreshedBody = refreshed.body as {
        accessToken: string;
        user: { email: string };
      };
      expect(refreshedBody.accessToken).toEqual(expect.any(String));
      expect(refreshedBody.user.email).toBe('ada@example.com');
      const newCookie = refreshCookie(refreshed.headers['set-cookie']);
      expect(newCookie).not.toBe(session.cookie);

      // Old cookie is no longer valid after rotation.
      const reused = await ctx
        .http()
        .post(`${API}/auth/refresh`)
        .set('Cookie', session.cookie)
        .expect(401);
      expectErrorShape(reused.body, 401, 'INVALID_REFRESH_TOKEN');

      await ctx
        .http()
        .post(`${API}/auth/logout`)
        .set('Authorization', `Bearer ${refreshedBody.accessToken}`)
        .expect(204);

      await ctx
        .http()
        .post(`${API}/auth/refresh`)
        .set('Cookie', newCookie)
        .expect(401);
    });

    it('refresh without a cookie is 401', async () => {
      const res = await ctx.http().post(`${API}/auth/refresh`).expect(401);
      expectErrorShape(res.body, 401, 'INVALID_REFRESH_TOKEN');
    });

    it('logout requires a token', async () => {
      await ctx.http().post(`${API}/auth/logout`).expect(401);
    });

    it('records USER_REGISTERED and USER_LOGIN activity', async () => {
      const rows: { action: string }[] = await ctx.dataSource.query(
        `SELECT action FROM activity_logs ORDER BY id`,
      );
      const actions = rows.map((r) => r.action);
      expect(actions).toContain('USER_REGISTERED');
      expect(actions).toContain('USER_LOGIN');
    });
  });

  describe('misc', () => {
    it('GET /health is public', async () => {
      const res = await ctx.http().get(`${API}/health`).expect(200);
      expect(res.body).toEqual({ status: 'ok', db: 'up', ai: 'down' });
    });

    it('unknown routes use the error shape', async () => {
      const res = await ctx.http().get(`${API}/nope`).expect(404);
      expectErrorShape(res.body, 404, 'NOT_FOUND');
    });

    it('malformed JSON is a 400 in the error shape', async () => {
      const res = await ctx
        .http()
        .post(`${API}/auth/login`)
        .set('Content-Type', 'application/json')
        .send('{"email":')
        .expect(400);
      expectErrorShape(res.body, 400);
    });
  });
});
