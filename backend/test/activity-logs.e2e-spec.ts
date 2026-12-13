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

interface LogRow {
  id: string;
  at: string;
  actor: { id: string; name: string; role: string } | null;
  action: string;
  entityType: string;
  entityId: string | null;
  entityTitle?: string;
  ip?: string;
  meta: Record<string, unknown>;
}

interface LogPage {
  data: LogRow[];
  meta: { page: number; limit: number; total: number; totalPages: number };
}

/** FR-12: the admin activity log API (M9) and that every key action is recorded. */
describe('Activity logs (e2e)', () => {
  let ctx: TestContext;
  const ids: Record<string, string> = {};
  const sessions: Record<string, LoginResult> = {};

  beforeAll(async () => {
    ctx = await createTestApp();
    for (const [key, role] of [
      ['admin', Role.ADMIN],
      ['writer', Role.WRITER],
      ['reader', Role.READER],
    ] as const) {
      ids[key] = await insertUser(ctx.dataSource, {
        email: `${key}@sonder.test`,
        role,
        name: `Test ${key}`,
      });
      sessions[key] = await login(ctx, `${key}@sonder.test`);
    }
  });

  afterAll(async () => {
    await ctx?.app.close();
  });

  const auth = (key: string) => ({
    Authorization: `Bearer ${sessions[key].accessToken}`,
  });

  const logs = async (qs = ''): Promise<LogPage> =>
    (
      await ctx
        .http()
        .get(`${API}/admin/activity-logs${qs}`)
        .set(auth('admin'))
        .expect(200)
    ).body as LogPage;

  describe('auth events', () => {
    it('records register and login with a hashed IP, never the raw address', async () => {
      await ctx
        .http()
        .post(`${API}/auth/register`)
        .send({
          name: 'New Person',
          email: 'new@sonder.test',
          password: 'abcdefg1',
        })
        .expect(201);
      const page = await logs('?action=USER_REGISTERED,USER_LOGIN&limit=50');
      const reg = page.data.find(
        (r) => r.action === 'USER_REGISTERED' && r.entityTitle === 'New Person',
      );
      expect(reg).toBeDefined();
      expect(reg?.ip).toMatch(/^[0-9a-f]{16}$/);
      expect(reg?.actor).toEqual({
        id: reg?.entityId,
        name: 'New Person',
        role: 'READER',
      });
      expect(page.data.some((r) => r.action === 'USER_LOGIN')).toBe(true);
      expect(JSON.stringify(page)).not.toMatch(/127\.0\.0\.1|::1|::ffff/);
    });

    it('records failed logins without the typed password or an unknown email', async () => {
      await ctx
        .http()
        .post(`${API}/auth/login`)
        .send({ email: 'reader@sonder.test', password: 'wrongPass9' })
        .expect(401);
      await ctx
        .http()
        .post(`${API}/auth/login`)
        .send({ email: 'ghost@sonder.test', password: 'ghostPass9' })
        .expect(401);

      const page = await logs('?action=USER_LOGIN_FAILED');
      expect(page.meta.total).toBe(2);
      const [unknown, wrong] = page.data; // newest first
      expect(unknown).toMatchObject({
        actor: null,
        entityId: null,
        meta: { reason: 'UNKNOWN_EMAIL' },
      });
      expect(wrong).toMatchObject({
        actor: { id: ids.reader },
        entityId: ids.reader,
        meta: { reason: 'WRONG_PASSWORD' },
      });
      const raw = JSON.stringify(page);
      for (const secret of [
        'wrongPass9',
        'ghostPass9',
        'ghost@sonder.test',
        TEST_PASSWORD,
      ]) {
        expect(raw).not.toContain(secret);
      }
    });
  });

  describe('taxonomy and article events', () => {
    let articleId: string;

    it('category create/update/delete and tag rename/delete are logged with titles', async () => {
      const cat = await ctx
        .http()
        .post(`${API}/categories`)
        .set(auth('admin'))
        .send({ name: 'Health' })
        .expect(201);
      const catId = (cat.body as { id: string }).id;
      await ctx
        .http()
        .patch(`${API}/categories/${catId}`)
        .set(auth('admin'))
        .send({ name: 'Health & Science' })
        .expect(200);

      const draft = await ctx
        .http()
        .post(`${API}/articles`)
        .set(auth('writer'))
        .send({
          title: 'Hospitals and machine learning',
          bodyHtml: '<p>Short draft.</p>',
          categoryId: catId,
          tags: ['old-tag'],
        })
        .expect(201);
      articleId = (draft.body as { id: string }).id;
      const tag = (draft.body as { tags: { id: string }[] }).tags[0];

      await ctx
        .http()
        .patch(`${API}/tags/${tag.id}`)
        .set(auth('admin'))
        .send({ name: 'New Tag' })
        .expect(200);
      await ctx
        .http()
        .delete(`${API}/tags/${tag.id}`)
        .set(auth('admin'))
        .expect(204);

      const page = await logs(
        '?action=CATEGORY_CREATED&action=CATEGORY_UPDATED&action=TAG_RENAMED&action=TAG_DELETED',
      );
      expect(page.data.map((r) => r.action)).toEqual([
        'TAG_DELETED',
        'TAG_RENAMED',
        'CATEGORY_UPDATED',
        'CATEGORY_CREATED',
      ]);
      // Current name for a live category; recorded name for a deleted tag.
      expect(page.data[3].entityTitle).toBe('Health & Science');
      expect(page.data[0].entityTitle).toBe('New Tag');
    });

    it('article create/update/delete are logged; filter by entity id returns the chain', async () => {
      await ctx
        .http()
        .patch(`${API}/articles/${articleId}`)
        .set(auth('writer'))
        .send({ title: 'Hospitals and AI' })
        .expect(200);
      await ctx
        .http()
        .delete(`${API}/articles/${articleId}`)
        .set(auth('writer'))
        .expect(204);

      const page = await logs(
        `?entityType=article&entityId=${articleId}&limit=50`,
      );
      expect(page.data.map((r) => r.action)).toEqual([
        'ARTICLE_DELETED',
        'ARTICLE_UPDATED',
        'ARTICLE_CREATED',
      ]);
      // Soft-deleted article: still titled.
      expect(page.data.every((r) => r.entityTitle === 'Hospitals and AI')).toBe(
        true,
      );
      expect(page.data[0].actor).toEqual({
        id: ids.writer,
        name: 'Test writer',
        role: 'WRITER',
      });
      // Body text is never copied into the log.
      expect(JSON.stringify(page)).not.toContain('Short draft');
    });

    it('category delete is logged', async () => {
      const cat = await ctx
        .http()
        .post(`${API}/categories`)
        .set(auth('admin'))
        .send({ name: 'Temporary' })
        .expect(201);
      const id = (cat.body as { id: string }).id;
      await ctx
        .http()
        .delete(`${API}/categories/${id}`)
        .set(auth('admin'))
        .expect(204);
      const page = await logs(`?action=CATEGORY_DELETED&entityId=${id}`);
      expect(page.data).toHaveLength(1);
      expect(page.data[0].entityTitle).toBe('Temporary');
    });
  });

  describe('list API', () => {
    it('returns the documented row shape, newest first, without emails', async () => {
      const page = await logs('?limit=5');
      expect(page.meta).toEqual(
        expect.objectContaining({
          page: 1,
          limit: 5,
          total: expect.any(Number),
        }),
      );
      const row = page.data[0];
      expect(Object.keys(row).sort()).toEqual(
        expect.arrayContaining([
          'action',
          'actor',
          'at',
          'entityId',
          'entityType',
          'id',
          'meta',
        ]),
      );
      expect(row).not.toHaveProperty('createdAt');
      expect(JSON.stringify(page)).not.toContain('@sonder.test');
      const times = page.data.map((r) => new Date(r.at).getTime());
      expect([...times].sort((a, b) => b - a)).toEqual(times);
    });

    it('paginates', async () => {
      const all = await logs('?limit=50');
      const p2 = await logs('?limit=2&page=2');
      expect(p2.data.map((r) => r.id)).toEqual(
        all.data.slice(2, 4).map((r) => r.id),
      );
      expect(p2.meta.totalPages).toBe(Math.ceil(all.meta.total / 2));
    });

    it('combines actor and action filters', async () => {
      const page = await logs(`?actor=${ids.admin}&action=CATEGORY_CREATED`);
      expect(page.data.length).toBeGreaterThan(0);
      expect(
        page.data.every(
          (r) => r.actor?.id === ids.admin && r.action === 'CATEGORY_CREATED',
        ),
      ).toBe(true);
    });

    it('validates filters', async () => {
      for (const qs of [
        '?action=not-valid',
        '?entityId=nope',
        '?from=2026-12-31&to=2026-01-01',
        '?limit=500',
      ]) {
        const res = await ctx
          .http()
          .get(`${API}/admin/activity-logs${qs}`)
          .set(auth('admin'))
          .expect(400);
        expectErrorShape(res.body, 400);
      }
    });

    it('GET /actions lists distinct codes A→Z (admin only)', async () => {
      const res = await ctx
        .http()
        .get(`${API}/admin/activity-logs/actions`)
        .set(auth('admin'))
        .expect(200);
      const actions = res.body as string[];
      expect(actions).toEqual(
        expect.arrayContaining([
          'ARTICLE_CREATED',
          'CATEGORY_CREATED',
          'USER_LOGIN',
          'USER_LOGIN_FAILED',
        ]),
      );
      expect([...actions].sort()).toEqual(actions);
      expect(new Set(actions).size).toBe(actions.length);

      for (const who of ['reader', 'writer']) {
        await ctx
          .http()
          .get(`${API}/admin/activity-logs/actions`)
          .set(auth(who))
          .expect(403);
      }
      await ctx.http().get(`${API}/admin/activity-logs/actions`).expect(401);
    });
  });
});
