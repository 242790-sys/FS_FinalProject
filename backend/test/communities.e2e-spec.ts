import { randomUUID } from 'crypto';
import { JwtService } from '@nestjs/jwt';
import { ArticleStatus } from '../src/common/enums/article-status.enum';
import { Role } from '../src/common/enums/role.enum';
import {
  API,
  createTestApp,
  expectErrorShape,
  insertArticle,
  insertCategory,
  insertUser,
  login,
  TestContext,
} from './utils/test-app';

type Method = 'get' | 'post' | 'patch' | 'delete';
interface Detail {
  id: string;
  slug: string;
  memberCount: number;
  archived: boolean;
  membership: { role: string; status: string } | null;
  team: { id: string; role: string }[];
  can: Record<'read' | 'seeMembers' | 'manage' | 'archive', boolean>;
  needsAdministrator: boolean;
}

/** FR-13, phase C1: communities, membership and community roles. */
describe('Communities (e2e)', () => {
  let ctx: TestContext;
  const ids: Record<string, string> = {};
  const tokens: Record<string, string> = {};
  let tech: string;
  let culture: string;

  // owner, mod and member are ordinary readers: community roles don't come from site roles.
  const USERS = {
    admin: Role.ADMIN,
    editor: Role.EDITOR,
    writer: Role.WRITER,
    reader: Role.READER,
    owner: Role.READER,
    mod: Role.READER,
    member: Role.READER,
  } as const;
  type Who = keyof typeof USERS | 'visitor';

  beforeAll(async () => {
    ctx = await createTestApp();
    for (const [key, role] of Object.entries(USERS)) {
      const email = `${key}@sonder.test`;
      ids[key] = await insertUser(ctx.dataSource, { email, role });
      tokens[key] = (await login(ctx, email)).accessToken;
    }
    tech = await insertCategory(ctx.dataSource, {
      name: 'Technology',
      slug: 'technology',
    });
    culture = await insertCategory(ctx.dataSource, {
      name: 'Culture',
      slug: 'culture',
    });
  });
  afterAll(() => ctx?.app.close());

  beforeEach(() => ctx.dataSource.query('DELETE FROM communities'));

  const call = (who: Who, method: Method, path: string, body?: object) => {
    const req = ctx.http()[method](`${API}/communities${path}`);
    if (who !== 'visitor') req.set('Authorization', `Bearer ${tokens[who]}`);
    return body ? req.send(body) : req;
  };
  const create = async (name = 'Night Readers', categoryId = tech) =>
    (
      await call('admin', 'post', '', {
        name,
        description: 'Books after dark.',
        categoryId,
      }).expect(201)
    ).body as Detail;
  /** admin created it, owner runs it, mod moderates, member is a member. admin has left. */
  const staffed = async (name?: string) => {
    const c = await create(name);
    for (const who of ['owner', 'mod', 'member'] as const) {
      await call(who, 'post', `/${c.id}/join`).expect(200);
    }
    await call('admin', 'post', `/${c.id}/transfer`, {
      userId: ids.owner,
    }).expect(200);
    await call('owner', 'patch', `/${c.id}/members/${ids.mod}`, {
      role: 'MODERATOR',
    }).expect(200);
    await call('admin', 'delete', `/${c.id}/members/me`).expect(204);
    return c;
  };
  const detail = async (slug: string, who: Who = 'visitor') =>
    (await call(who, 'get', `/${slug}`).expect(200)).body as Detail;
  const setPrivate = (id: string) =>
    ctx.dataSource.query(
      `UPDATE communities SET visibility = 'PRIVATE' WHERE id = $1`,
      [id],
    );
  const setMember = (id: string, who: string, status: string) =>
    ctx.dataSource.query(
      `INSERT INTO community_members (community_id, user_id, status) VALUES ($1, $2, $3)`,
      [id, ids[who], status],
    );
  /** The stored count next to the real one, and how many administrators there are. */
  const facts = async (id: string) => {
    const rows: { stored: number; real: number; admins: number }[] =
      await ctx.dataSource.query(
        `SELECT c.member_count AS stored,
                (SELECT COUNT(*)::int FROM community_members m WHERE m.community_id = c.id AND m.status = 'ACTIVE') AS real,
                (SELECT COUNT(*)::int FROM community_members m WHERE m.community_id = c.id AND m.role = 'ADMINISTRATOR') AS admins
         FROM communities c WHERE c.id = $1`,
        [id],
      );
    return rows[0];
  };

  describe('every endpoint as every kind of user', () => {
    // visitor, reader, writer, editor, member, mod, owner, admin
    const WHO: Who[] = [
      'visitor',
      'reader',
      'writer',
      'editor',
      'member',
      'mod',
      'owner',
      'admin',
    ];
    const table: [
      string,
      Method,
      (c: Detail) => string,
      (() => object) | undefined,
      number[],
    ][] = [
      [
        'see the directory',
        'get',
        () => '',
        undefined,
        [200, 200, 200, 200, 200, 200, 200, 200],
      ],
      [
        'list joined ones',
        'get',
        () => '?joined=true',
        undefined,
        [401, 200, 200, 200, 200, 200, 200, 200],
      ],
      [
        'open one',
        'get',
        (c) => `/${c.slug}`,
        undefined,
        [200, 200, 200, 200, 200, 200, 200, 200],
      ],
      [
        'create',
        'post',
        () => '',
        () => ({ name: 'Another', description: 'Text', categoryId: tech }),
        [401, 403, 403, 403, 403, 403, 403, 201],
      ],
      [
        'edit details',
        'patch',
        (c) => `/${c.id}`,
        () => ({ description: 'New' }),
        [401, 403, 403, 403, 403, 403, 200, 200],
      ],
      [
        'archive',
        'patch',
        (c) => `/${c.id}`,
        () => ({ archived: true }),
        [401, 403, 403, 403, 403, 403, 403, 200],
      ],
      [
        'hand it over',
        'post',
        (c) => `/${c.id}/transfer`,
        () => ({ userId: ids.member }),
        [401, 403, 403, 403, 403, 403, 200, 200],
      ],
      [
        'change a role',
        'patch',
        (c) => `/${c.id}/members/${ids.member}`,
        () => ({ role: 'MODERATOR' }),
        [401, 403, 403, 403, 403, 403, 200, 200],
      ],
      [
        'see members',
        'get',
        (c) => `/${c.id}/members`,
        undefined,
        [401, 403, 403, 403, 200, 200, 200, 200],
      ],
      [
        'join',
        'post',
        (c) => `/${c.id}/join`,
        undefined,
        [401, 200, 200, 200, 200, 200, 200, 200],
      ],
      [
        'leave',
        'delete',
        (c) => `/${c.id}/members/me`,
        undefined,
        [401, 204, 204, 204, 204, 204, 409, 204],
      ],
    ];

    it.each(table)('%s', async (_name, method, path, body, expected) => {
      const got: number[] = [];
      for (const who of WHO) {
        await ctx.dataSource.query('DELETE FROM communities');
        const c = await staffed();
        const res = await call(who, method, path(c), body?.());
        if (res.status >= 400) expectErrorShape(res.body, res.status);
        got.push(res.status);
      }
      expect(got).toEqual(expected);
    });

    it('refuses a forged token and an expired one, so members are not shown as visitors', async () => {
      const c = await staffed();
      const expired = ctx.app.get(JwtService, { strict: false }).sign(
        { sub: ids.member, role: 'READER' },
        {
          secret: process.env.JWT_ACCESS_SECRET,
          expiresIn: -10,
        },
      );
      for (const token of [expired, `${tokens.member}x`]) {
        for (const path of ['', `/${c.slug}`]) {
          await ctx
            .http()
            .get(`${API}/communities${path}`)
            .set('Authorization', `Bearer ${token}`)
            .expect(401);
        }
      }
    });
  });

  describe('creating and editing', () => {
    it('makes the creator the community administrator', async () => {
      const c = await create('  Night   Readers ');
      expect(c).toMatchObject({
        name: 'Night Readers',
        slug: 'night-readers',
        visibility: 'PUBLIC',
        topic: { id: tech, name: 'Technology', slug: 'technology' },
        memberCount: 1,
        archived: false,
        membership: { role: 'ADMINISTRATOR', status: 'ACTIVE' },
        team: [{ id: ids.admin, role: 'ADMINISTRATOR' }],
        can: { read: true, seeMembers: true, manage: true, archive: true },
      });
      expect(JSON.stringify(c)).not.toContain('@sonder.test');
    });

    it('rejects bad input, and private communities until they are built', async () => {
      const good = { name: 'Good', description: 'Text', categoryId: tech };
      for (const bad of [
        { name: 'ab' },
        { name: '!!!' },
        { name: 'x'.repeat(81) },
        { description: '  ' },
        { description: 'x'.repeat(501) },
        { categoryId: 'nope' },
        { categoryId: randomUUID() },
        { visibility: 'PRIVATE' },
        { createdBy: ids.reader },
      ]) {
        const res = await call('admin', 'post', '', { ...good, ...bad });
        expect([bad, res.status]).toEqual([bad, 400]);
      }
      const c = await create();
      for (const bad of [
        { name: null },
        { description: null },
        { archived: 'yes' },
        { visibility: 'PRIVATE' },
        { memberCount: 5 },
      ]) {
        await call('admin', 'patch', `/${c.id}`, bad).expect(400);
      }
    });

    it('refuses a taken name in any case, also from two requests at once', async () => {
      await create('Book Club');
      const body = { name: 'BOOK club', description: 'x', categoryId: tech };
      const res = await call('admin', 'post', '', body).expect(409);
      expectErrorShape(res.body, 409, 'COMMUNITY_EXISTS');

      const both = await Promise.all(
        [1, 2].map(() =>
          call('admin', 'post', '', { ...body, name: 'Poetry' }),
        ),
      );
      expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
    });

    it('keeps the web address when the name changes', async () => {
      const c = await staffed();
      const res = await call('owner', 'patch', `/${c.id}`, {
        name: 'Late Readers',
        categoryId: culture,
      }).expect(200);
      expect(res.body).toMatchObject({
        name: 'Late Readers',
        slug: 'night-readers',
        topic: { slug: 'culture' },
      });
      await create('Other');
      await call('owner', 'patch', `/${c.id}`, { name: 'other' }).expect(409);
    });

    it('404s for unknown communities and members', async () => {
      await call('admin', 'get', '/nothing-here').expect(404);
      for (const id of [randomUUID(), 'not-an-id']) {
        await call('admin', 'patch', `/${id}`, { name: 'Abc' }).expect(404);
        await call('reader', 'post', `/${id}/join`).expect(404);
        await call('reader', 'delete', `/${id}/members/me`).expect(404);
        await call('admin', 'get', `/${id}/members`).expect(404);
      }
      const c = await staffed();
      await call('owner', 'patch', `/${c.id}/members/${ids.reader}`, {
        role: 'MODERATOR',
      }).expect(404);
      await call('owner', 'post', `/${c.id}/transfer`, {
        userId: ids.reader,
      }).expect(404);
    });
  });

  describe('directory', () => {
    it('searches, filters by topic, pages, and lists what I joined', async () => {
      const a = await create('Alpha');
      await create('Beta 100%', culture);
      await create('Gamma');
      await call('reader', 'post', `/${a.id}/join`).expect(200);
      const names = async (query: string, who: Who = 'visitor') =>
        (
          (await call(who, 'get', query).expect(200)).body as {
            data: { name: string }[];
          }
        ).data.map((c) => c.name);

      expect(await names('')).toEqual(['Alpha', 'Beta 100%', 'Gamma']);
      expect(await names('?q=ALPH')).toEqual(['Alpha']);
      expect(await names('?q=after%20dark')).toHaveLength(3);
      expect(await names('?q=%25')).toEqual(['Beta 100%']);
      expect(await names('?topic=culture')).toEqual(['Beta 100%']);
      expect(await names('?topic=none')).toEqual([]);
      expect(await names('?joined=true', 'reader')).toEqual(['Alpha']);
      expect(await names('?joined=true', 'writer')).toEqual([]);
      expect(await names('?limit=1&page=2')).toEqual(['Beta 100%']);
      await call('visitor', 'get', '?joined=maybe').expect(400);

      await call('admin', 'patch', `/${a.id}`, { archived: true }).expect(200);
      expect(await names('')).toEqual(['Beta 100%', 'Gamma', 'Alpha']);
    });

    it('lists members most senior first and finds them by name', async () => {
      const c = await staffed();
      const names = async (query = '') =>
        (
          (await call('member', 'get', `/${c.id}/members${query}`).expect(200))
            .body as { data: { name: string }[] }
        ).data.map((m) => m.name);
      expect(await names()).toEqual(['owner', 'mod', 'member']);
      expect(await names('?q=MEM')).toEqual(['member']);
    });
  });

  describe('roles and ownership', () => {
    it('hands over: one administrator, the old one becomes a moderator and loses the right', async () => {
      const c = await staffed();
      const res = await call('owner', 'post', `/${c.id}/transfer`, {
        userId: ids.member,
      }).expect(200);
      const body = res.body as Detail;
      expect(body.team).toHaveLength(3);
      expect(body.team[0]).toMatchObject({
        id: ids.member,
        role: 'ADMINISTRATOR',
      });
      expect(body.membership?.role).toBe('MODERATOR');
      expect(body.can.manage).toBe(false);
      await call('owner', 'patch', `/${c.id}`, { description: 'x' }).expect(
        403,
      );
      await call('owner', 'delete', `/${c.id}/members/me`).expect(204);
      expect(await facts(c.id)).toEqual({ stored: 2, real: 2, admins: 1 });
    });

    it('keeps the administrator in place until the community is handed over', async () => {
      const c = await staffed();
      for (const who of ['owner', 'admin'] as const) {
        const res = await call(who, 'patch', `/${c.id}/members/${ids.owner}`, {
          role: 'MEMBER',
        }).expect(409);
        expectErrorShape(res.body, 409, 'COMMUNITY_ADMINISTRATOR');
      }
      await call('owner', 'patch', `/${c.id}/members/${ids.member}`, {
        role: 'ADMINISTRATOR',
      }).expect(400);
      expect((await facts(c.id)).admins).toBe(1);
    });

    it('gives an administrator no power over another community', async () => {
      const mine = await staffed('Mine');
      const other = await create('Other');
      await call('member', 'post', `/${other.id}/join`).expect(200);
      await call('owner', 'patch', `/${other.id}`, { name: 'Hers' }).expect(
        403,
      );
      await call('owner', 'patch', `/${other.id}/members/${ids.member}`, {
        role: 'MODERATOR',
      }).expect(403);
      await call('owner', 'get', `/${other.id}/members`).expect(403);
      expect((await facts(mine.id)).admins).toBe(1);
    });

    it('tells site admins when the administrator is deactivated, and lets them name another', async () => {
      const c = await staffed();
      const deactivate = (who: string, isActive: boolean) =>
        ctx
          .http()
          .patch(`${API}/admin/users/${ids[who]}/status`)
          .set('Authorization', `Bearer ${tokens.admin}`)
          .send({ isActive })
          .expect(200);
      await deactivate('owner', false);
      await deactivate('mod', false);
      try {
        expect((await detail(c.slug, 'admin')).needsAdministrator).toBe(true);
        expect((await detail(c.slug, 'member')).needsAdministrator).toBe(false);
        await call('owner', 'patch', `/${c.id}`, { name: 'Abc' }).expect(401);
        const res = await call('admin', 'post', `/${c.id}/transfer`, {
          userId: ids.mod,
        }).expect(409);
        expectErrorShape(res.body, 409, 'ACCOUNT_DEACTIVATED');
        await call('admin', 'post', `/${c.id}/transfer`, {
          userId: ids.member,
        }).expect(200);
        expect((await detail(c.slug, 'admin')).needsAdministrator).toBe(false);
      } finally {
        await deactivate('owner', true);
        await deactivate('mod', true);
      }
    });

    it('records changes in the activity log under the community name', async () => {
      const c = await staffed();
      await call('admin', 'patch', `/${c.id}`, { archived: true }).expect(200);
      const res = await ctx
        .http()
        .get(`${API}/admin/activity-logs?entityId=${c.id}`)
        .set('Authorization', `Bearer ${tokens.admin}`)
        .expect(200);
      const rows = (
        res.body as { data: { action: string; entityTitle: string }[] }
      ).data;
      expect(rows.map((r) => r.action)).toEqual([
        'COMMUNITY_ARCHIVED',
        'COMMUNITY_ROLE_CHANGED',
        'COMMUNITY_TRANSFERRED',
        'COMMUNITY_CREATED',
      ]);
      expect(rows.every((r) => r.entityTitle === 'Night Readers')).toBe(true);
    });
  });

  describe('joining and leaving', () => {
    it('ignores repeats and keeps the count right', async () => {
      const c = await create();
      await call('reader', 'post', `/${c.id}/join`).expect(200);
      const again = await call('reader', 'post', `/${c.id}/join`).expect(200);
      expect((again.body as Detail).memberCount).toBe(2);
      await call('reader', 'delete', `/${c.id}/members/me`).expect(204);
      await call('reader', 'delete', `/${c.id}/members/me`).expect(204);
      expect(await facts(c.id)).toEqual({ stored: 1, real: 1, admins: 1 });
    });

    it('stays correct when many requests arrive together', async () => {
      const c = await staffed();
      const joins = await Promise.all([
        ...Array.from({ length: 6 }, () =>
          call('reader', 'post', `/${c.id}/join`),
        ),
        call('writer', 'post', `/${c.id}/join`),
        call('editor', 'post', `/${c.id}/join`),
      ]);
      expect(joins.every((r) => r.status === 200)).toBe(true);
      expect(await facts(c.id)).toEqual({ stored: 6, real: 6, admins: 1 });

      // Two transfers at once: the first removes the right the second one needs.
      const transfers = await Promise.all(
        [ids.mod, ids.member].map((userId) =>
          call('owner', 'post', `/${c.id}/transfer`, { userId }),
        ),
      );
      expect(transfers.map((r) => r.status).sort()).toEqual([200, 403]);

      const leaves = await Promise.all(
        Array.from({ length: 6 }, () =>
          call('reader', 'delete', `/${c.id}/members/me`),
        ),
      );
      expect(leaves.every((r) => r.status === 204)).toBe(true);
      expect(await facts(c.id)).toEqual({ stored: 5, real: 5, admins: 1 });
    });

    it('never ends up without an administrator when a transfer meets the new one leaving', async () => {
      for (let i = 0; i < 5; i++) {
        const c = await staffed(`Race ${i}`);
        await Promise.all([
          call('owner', 'post', `/${c.id}/transfer`, { userId: ids.member }),
          call('member', 'delete', `/${c.id}/members/me`),
        ]);
        const f = await facts(c.id);
        expect(f.admins).toBe(1);
        expect(f.stored).toBe(f.real);
      }
    });

    it('limits joins per person', async () => {
      const previous = process.env.THROTTLE_COMMUNITY_JOIN_LIMIT;
      process.env.THROTTLE_COMMUNITY_JOIN_LIMIT = '2';
      try {
        const c = await create();
        const email = 'eager@sonder.test';
        await insertUser(ctx.dataSource, { email, role: Role.READER });
        const { accessToken } = await login(ctx, email);
        const join = () =>
          ctx
            .http()
            .post(`${API}/communities/${c.id}/join`)
            .set('Authorization', `Bearer ${accessToken}`);
        await join().expect(200);
        await join().expect(200);
        await join().expect(429);
      } finally {
        process.env.THROTTLE_COMMUNITY_JOIN_LIMIT = previous;
      }
    });

    it('makes an archived community read-only, except for leaving', async () => {
      const c = await staffed();
      await call('admin', 'patch', `/${c.id}`, { archived: true }).expect(200);
      expect((await detail(c.slug)).archived).toBe(true);
      for (const req of [
        call('reader', 'post', `/${c.id}/join`),
        call('owner', 'patch', `/${c.id}`, { name: 'New name' }),
        call('owner', 'post', `/${c.id}/transfer`, { userId: ids.mod }),
        call('owner', 'patch', `/${c.id}/members/${ids.member}`, {
          role: 'MODERATOR',
        }),
      ]) {
        expectErrorShape((await req.expect(409)).body, 409);
      }
      await call('member', 'delete', `/${c.id}/members/me`).expect(204);
      await call('admin', 'patch', `/${c.id}`, { archived: false }).expect(200);
      await call('reader', 'post', `/${c.id}/join`).expect(200);
    });
  });

  describe('private communities (the row is made by SQL, the API refuses to)', () => {
    it('shows outsiders the name and size but not the people', async () => {
      const c = await staffed();
      await setPrivate(c.id);
      await setMember(c.id, 'reader', 'PENDING');
      await setMember(c.id, 'writer', 'BLOCKED');
      for (const who of ['visitor', 'reader', 'writer', 'editor'] as const) {
        const d = await detail(c.slug, who);
        expect([who, d.can.read, d.team]).toEqual([who, false, []]);
        expect(JSON.stringify(d)).not.toContain(ids.owner);
        await call(who, 'get', `/${c.id}/members`).expect(
          who === 'visitor' ? 401 : 403,
        );
      }
      for (const who of ['member', 'mod', 'owner', 'admin'] as const) {
        const d = await detail(c.slug, who);
        expect([who, d.can.read, d.team.length]).toEqual([who, true, 2]);
        await call(who, 'get', `/${c.id}/members`).expect(200);
      }
    });

    it('cannot be joined directly, and a block survives leaving', async () => {
      const c = await staffed();
      await setMember(c.id, 'writer', 'BLOCKED');
      await call('writer', 'post', `/${c.id}/join`).expect(403);
      await call('writer', 'delete', `/${c.id}/members/me`).expect(204);
      await call('writer', 'post', `/${c.id}/join`).expect(403);
      await setPrivate(c.id);
      await call('editor', 'post', `/${c.id}/join`).expect(403);
      expect(await facts(c.id)).toEqual({ stored: 3, real: 3, admins: 1 });
    });
  });

  describe('what the database guarantees', () => {
    it('removes only member rows when a community row is deleted', async () => {
      const articleId = await insertArticle(ctx.dataSource, {
        authorId: ids.writer,
        title: 'Kept',
        slug: 'kept',
        status: ArticleStatus.PUBLISHED,
        categoryId: tech,
      });
      await ctx
        .http()
        .post(`${API}/articles/${articleId}/comments`)
        .set('Authorization', `Bearer ${tokens.member}`)
        .send({ body: 'Still here' })
        .expect(201);
      const c = await staffed();
      const other = await staffed('Other');
      const count = async () => {
        const rows: Record<string, number>[] = await ctx.dataSource.query(
          `SELECT (SELECT COUNT(*)::int FROM users) AS users,
                  (SELECT COUNT(*)::int FROM articles) AS articles,
                  (SELECT COUNT(*)::int FROM comments) AS comments,
                  (SELECT COUNT(*)::int FROM categories) AS categories,
                  (SELECT COUNT(*)::int FROM activity_logs) AS logs`,
        );
        return rows[0];
      };
      const before = await count();
      expect(before.comments).toBe(1);
      await ctx.dataSource.query('DELETE FROM communities WHERE id = $1', [
        c.id,
      ]);
      expect(await count()).toEqual(before);
      expect(await facts(other.id)).toEqual({ stored: 3, real: 3, admins: 1 });
    });

    it('has no delete endpoint', async () => {
      const c = await create();
      await call('admin', 'delete', `/${c.id}`).expect(404);
      await detail(c.slug);
    });

    it('refuses a second administrator, a blocked moderator and a negative count', async () => {
      const c = await staffed();
      for (const sql of [
        `UPDATE community_members SET role = 'ADMINISTRATOR' WHERE community_id = $1`,
        `UPDATE community_members SET status = 'BLOCKED' WHERE community_id = $1 AND role = 'MODERATOR'`,
        `UPDATE communities SET member_count = -1 WHERE id = $1`,
      ]) {
        await expect(ctx.dataSource.query(sql, [c.id])).rejects.toThrow();
      }
    });

    it('keeps a category that a community uses', async () => {
      const id = await insertCategory(ctx.dataSource, {
        name: 'Gardening',
        slug: 'gardening',
      });
      const c = await create('Growers', id);
      const remove = () =>
        ctx
          .http()
          .delete(`${API}/categories/${id}`)
          .set('Authorization', `Bearer ${tokens.admin}`);
      const res = await remove().expect(409);
      expectErrorShape(res.body, 409, 'CATEGORY_IN_USE');
      expect((res.body as { message: string }).message).toContain(
        'used by 1 community.',
      );
      await call('admin', 'patch', `/${c.id}`, { categoryId: tech }).expect(
        200,
      );
      await remove().expect(204);
    });
  });
});
