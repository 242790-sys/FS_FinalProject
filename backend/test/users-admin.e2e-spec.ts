import { Role } from '../src/common/enums/role.enum';
import {
  API,
  createTestApp,
  expectErrorShape,
  insertUser,
  login,
  LoginResult,
  TEST_PASSWORD,
  TestContext,
} from './utils/test-app';

describe('Users & admin (e2e)', () => {
  let ctx: TestContext;
  const ids: Record<string, string> = {};
  const sessions: Record<string, LoginResult> = {};

  beforeAll(async () => {
    ctx = await createTestApp();
    for (const [key, role] of [
      ['admin', Role.ADMIN],
      ['admin2', Role.ADMIN],
      ['editor', Role.EDITOR],
      ['writer', Role.WRITER],
      ['reader', Role.READER],
      ['target', Role.READER],
    ] as const) {
      ids[key] = await insertUser(ctx.dataSource, {
        email: `${key}@sonder.test`,
        role,
        name: `Test ${key}`,
      });
    }
    for (const key of ['admin', 'editor', 'writer', 'reader']) {
      sessions[key] = await login(ctx, `${key}@sonder.test`);
    }
  });

  afterAll(async () => {
    await ctx?.app.close();
  });

  const auth = (key: string) => ({
    Authorization: `Bearer ${sessions[key].accessToken}`,
  });

  describe('role checks on admin endpoints', () => {
    const endpoints = () =>
      [
        ['get', `${API}/admin/users`, undefined],
        ['patch', `${API}/admin/users/${ids.target}/role`, { role: 'WRITER' }],
        [
          'patch',
          `${API}/admin/users/${ids.target}/status`,
          { isActive: false },
        ],
        ['get', `${API}/admin/activity-logs`, undefined],
      ] as const;

    it('returns 401 without a token', async () => {
      for (const [method, url, body] of endpoints()) {
        const res = await ctx.http()[method](url).send(body).expect(401);
        expectErrorShape(res.body, 401, 'UNAUTHORIZED');
      }
    });

    it.each(['reader', 'writer', 'editor'])(
      'returns 403 for %s',
      async (who) => {
        for (const [method, url, body] of endpoints()) {
          const res = await ctx
            .http()
            [method](url)
            .set(auth(who))
            .send(body)
            .expect(403);
          expectErrorShape(res.body, 403, 'FORBIDDEN');
        }
      },
    );
  });

  describe('GET /admin/users', () => {
    it('lists users with pagination meta and no secrets', async () => {
      const res = await ctx
        .http()
        .get(`${API}/admin/users?limit=2&page=1`)
        .set(auth('admin'))
        .expect(200);
      const body = res.body as {
        data: unknown[];
        meta: {
          page: number;
          limit: number;
          total: number;
          totalPages: number;
        };
      };
      expect(body.data).toHaveLength(2);
      expect(body.meta).toEqual({ page: 1, limit: 2, total: 6, totalPages: 3 });
      expect(JSON.stringify(body)).not.toMatch(
        /passwordHash|refreshTokenHash|\$2[aby]\$/,
      );
    });

    it('filters by search, role and isActive', async () => {
      const bySearch = await ctx
        .http()
        .get(`${API}/admin/users?search=EDIT`)
        .set(auth('admin'))
        .expect(200);
      expect(
        (bySearch.body as { data: { email: string }[] }).data.map(
          (u) => u.email,
        ),
      ).toEqual(['editor@sonder.test']);

      const byRole = await ctx
        .http()
        .get(`${API}/admin/users?role=ADMIN`)
        .set(auth('admin'))
        .expect(200);
      expect((byRole.body as { meta: { total: number } }).meta.total).toBe(2);

      const inactive = await ctx
        .http()
        .get(`${API}/admin/users?isActive=false`)
        .set(auth('admin'))
        .expect(200);
      expect((inactive.body as { meta: { total: number } }).meta.total).toBe(0);
    });

    it('rejects limit > 50 and bad filters', async () => {
      const res = await ctx
        .http()
        .get(`${API}/admin/users?limit=51`)
        .set(auth('admin'))
        .expect(400);
      expectErrorShape(res.body, 400, 'VALIDATION_ERROR');
      await ctx
        .http()
        .get(`${API}/admin/users?role=KING`)
        .set(auth('admin'))
        .expect(400);
      await ctx
        .http()
        .get(`${API}/admin/users?isActive=maybe`)
        .set(auth('admin'))
        .expect(400);
    });
  });

  describe('role changes', () => {
    it('admin cannot change own role', async () => {
      const res = await ctx
        .http()
        .patch(`${API}/admin/users/${ids.admin}/role`)
        .set(auth('admin'))
        .send({ role: 'READER' })
        .expect(403);
      expectErrorShape(res.body, 403, 'CANNOT_CHANGE_OWN_ROLE');
    });

    it('rejects an invalid role and unknown user', async () => {
      await ctx
        .http()
        .patch(`${API}/admin/users/${ids.target}/role`)
        .set(auth('admin'))
        .send({ role: 'OWNER' })
        .expect(400);
      await ctx
        .http()
        .patch(`${API}/admin/users/00000000-0000-4000-8000-000000000000/role`)
        .set(auth('admin'))
        .send({ role: 'WRITER' })
        .expect(404);
      await ctx
        .http()
        .patch(`${API}/admin/users/not-a-uuid/role`)
        .set(auth('admin'))
        .send({ role: 'WRITER' })
        .expect(404);
    });

    it('changes the role, logs it, revokes the refresh token and applies to existing access tokens', async () => {
      const target = await login(ctx, 'target@sonder.test');

      const res = await ctx
        .http()
        .patch(`${API}/admin/users/${ids.target}/role`)
        .set(auth('admin'))
        .send({ role: 'WRITER' })
        .expect(200);
      expect((res.body as { role: string }).role).toBe('WRITER');

      // Existing access token now reflects the new role (strategy re-reads the DB).
      const me = await ctx
        .http()
        .get(`${API}/auth/me`)
        .set('Authorization', `Bearer ${target.accessToken}`)
        .expect(200);
      expect((me.body as { role: string }).role).toBe('WRITER');

      // Refresh token was cleared.
      await ctx
        .http()
        .post(`${API}/auth/refresh`)
        .set('Cookie', target.cookie)
        .expect(401);

      const logs = await ctx
        .http()
        .get(
          `${API}/admin/activity-logs?action=USER_ROLE_CHANGED&entityType=USER`,
        )
        .set(auth('admin'))
        .expect(200);
      const entry = (
        logs.body as {
          data: {
            actor: { id: string };
            entityId: string;
            meta: unknown;
          }[];
        }
      ).data[0];
      expect(entry.actor.id).toBe(ids.admin);
      expect(entry.entityId).toBe(ids.target);
      expect(entry.meta).toEqual({ from: 'READER', to: 'WRITER' });
    });

    it('a demoted admin loses admin access immediately', async () => {
      const second = await login(ctx, 'admin2@sonder.test');
      await ctx
        .http()
        .get(`${API}/admin/users`)
        .set('Authorization', `Bearer ${second.accessToken}`)
        .expect(200);
      await ctx
        .http()
        .patch(`${API}/admin/users/${ids.admin2}/role`)
        .set(auth('admin'))
        .send({ role: 'EDITOR' })
        .expect(200);
      await ctx
        .http()
        .get(`${API}/admin/users`)
        .set('Authorization', `Bearer ${second.accessToken}`)
        .expect(403);
    });
  });

  describe('deactivation', () => {
    it('admin cannot deactivate self', async () => {
      const res = await ctx
        .http()
        .patch(`${API}/admin/users/${ids.admin}/status`)
        .set(auth('admin'))
        .send({ isActive: false })
        .expect(403);
      expectErrorShape(res.body, 403, 'CANNOT_CHANGE_OWN_STATUS');
    });

    it('deactivated user cannot log in, and their access and refresh tokens stop working', async () => {
      const victim = await login(ctx, 'reader@sonder.test');

      const res = await ctx
        .http()
        .patch(`${API}/admin/users/${ids.reader}/status`)
        .set(auth('admin'))
        .send({ isActive: false })
        .expect(200);
      expect((res.body as { isActive: boolean }).isActive).toBe(false);

      const loginRes = await ctx
        .http()
        .post(`${API}/auth/login`)
        .send({ email: 'reader@sonder.test', password: TEST_PASSWORD })
        .expect(403);
      expectErrorShape(loginRes.body, 403, 'ACCOUNT_DEACTIVATED');

      const meRes = await ctx
        .http()
        .get(`${API}/auth/me`)
        .set('Authorization', `Bearer ${victim.accessToken}`)
        .expect(401);
      expectErrorShape(meRes.body, 401, 'ACCOUNT_DEACTIVATED');

      await ctx
        .http()
        .post(`${API}/auth/refresh`)
        .set('Cookie', victim.cookie)
        .expect(401);
    });

    it('reactivation lets the user log in again and both actions are logged', async () => {
      await ctx
        .http()
        .patch(`${API}/admin/users/${ids.reader}/status`)
        .set(auth('admin'))
        .send({ isActive: true })
        .expect(200);
      sessions.reader = await login(ctx, 'reader@sonder.test');

      const logs = await ctx
        .http()
        .get(`${API}/admin/activity-logs?actor=${ids.admin}`)
        .set(auth('admin'))
        .expect(200);
      const actions = (logs.body as { data: { action: string }[] }).data.map(
        (l) => l.action,
      );
      expect(actions).toEqual(
        expect.arrayContaining(['USER_DEACTIVATED', 'USER_REACTIVATED']),
      );
      // Newest first.
      expect(actions.indexOf('USER_REACTIVATED')).toBeLessThan(
        actions.indexOf('USER_DEACTIVATED'),
      );
    });

    it('rejects a non-boolean isActive', async () => {
      await ctx
        .http()
        .patch(`${API}/admin/users/${ids.reader}/status`)
        .set(auth('admin'))
        .send({ isActive: 'no' })
        .expect(400);
    });
  });

  describe('activity log filters', () => {
    it('filters by date range and validates input', async () => {
      const future = await ctx
        .http()
        .get(`${API}/admin/activity-logs?from=2999-01-01`)
        .set(auth('admin'))
        .expect(200);
      expect((future.body as { meta: { total: number } }).meta.total).toBe(0);

      const today = new Date().toISOString().slice(0, 10);
      const now = await ctx
        .http()
        .get(`${API}/admin/activity-logs?from=${today}&to=${today}`)
        .set(auth('admin'))
        .expect(200);
      expect(
        (now.body as { meta: { total: number } }).meta.total,
      ).toBeGreaterThan(0);

      await ctx
        .http()
        .get(`${API}/admin/activity-logs?from=yesterday`)
        .set(auth('admin'))
        .expect(400);
      await ctx
        .http()
        .get(`${API}/admin/activity-logs?actor=nope`)
        .set(auth('admin'))
        .expect(400);
    });

    it('has no write endpoints', async () => {
      await ctx
        .http()
        .post(`${API}/admin/activity-logs`)
        .set(auth('admin'))
        .send({})
        .expect(404);
      await ctx
        .http()
        .delete(`${API}/admin/activity-logs/1`)
        .set(auth('admin'))
        .expect(404);
    });
  });

  describe('self-service', () => {
    it('PATCH /users/me updates name and bio', async () => {
      const res = await ctx
        .http()
        .patch(`${API}/users/me`)
        .set(auth('writer'))
        .send({ name: '  Wren Hayes ', bio: 'Writes about cities.' })
        .expect(200);
      expect(res.body).toMatchObject({
        name: 'Wren Hayes',
        bio: 'Writes about cities.',
      });
      expect(JSON.stringify(res.body)).not.toMatch(
        /passwordHash|refreshTokenHash/,
      );
    });

    it('PATCH /users/me rejects role and other unknown fields', async () => {
      const res = await ctx
        .http()
        .patch(`${API}/users/me`)
        .set(auth('writer'))
        .send({ role: 'ADMIN' })
        .expect(400);
      expectErrorShape(res.body, 400, 'VALIDATION_ERROR');
      expect(
        (res.body as { details: { field: string }[] }).details[0].field,
      ).toBe('role');
    });

    it('PATCH /users/me/password checks the current password and policy', async () => {
      const wrong = await ctx
        .http()
        .patch(`${API}/users/me/password`)
        .set(auth('writer'))
        .send({ currentPassword: 'wrongPass9', newPassword: 'newPass456' })
        .expect(400);
      expectErrorShape(wrong.body, 400, 'INVALID_CURRENT_PASSWORD');

      await ctx
        .http()
        .patch(`${API}/users/me/password`)
        .set(auth('writer'))
        .send({ currentPassword: TEST_PASSWORD, newPassword: 'short' })
        .expect(400);

      await ctx
        .http()
        .patch(`${API}/users/me/password`)
        .set(auth('writer'))
        .send({ currentPassword: TEST_PASSWORD, newPassword: 'newPass456' })
        .expect(204);

      await ctx
        .http()
        .post(`${API}/auth/login`)
        .send({ email: 'writer@sonder.test', password: TEST_PASSWORD })
        .expect(401);
      await login(ctx, 'writer@sonder.test', 'newPass456');
    });

    it('GET /users/:id/profile is public and only exposes public fields', async () => {
      const res = await ctx
        .http()
        .get(`${API}/users/${ids.writer}/profile`)
        .expect(200);
      expect(Object.keys(res.body as object).sort()).toEqual([
        'avatarUrl',
        'bio',
        'id',
        'joinedAt',
        'name',
        'publishedCount',
        'role',
      ]);
      expect((res.body as { publishedCount: number }).publishedCount).toBe(0);
      await ctx
        .http()
        .get(`${API}/users/00000000-0000-4000-8000-000000000000/profile`)
        .expect(404);
    });
  });
});
