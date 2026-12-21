import { randomUUID } from 'crypto';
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
interface PostBody {
  id: string;
  title: string | null;
  body: string | null;
  editedAt: string | null;
  can: Record<'comment' | 'edit' | 'remove' | 'moderate', boolean>;
}
interface CommentBody {
  id: string;
  body: string | null;
  state: string;
  editedAt: string | null;
  replies: CommentBody[];
}
interface Page<T> {
  data: T[];
  meta: { total: number; totalPages: number };
}
interface Row {
  id: string;
  title: string;
  headline: string | null;
}

/** FR-13, phase C2: posts, comments, notifications and search. */
describe('Community posts (e2e)', () => {
  let ctx: TestContext;
  const ids: Record<string, string> = {};
  const tokens: Record<string, string> = {};
  let topic: string;
  let open: string;
  let secret: string;

  // Everyone but the site staff is an ordinary reader: community roles come from the rows.
  const USERS = {
    outsider: Role.READER,
    blocked: Role.READER,
    otherMod: Role.READER,
    editor: Role.EDITOR,
    member: Role.READER,
    author: Role.READER,
    mod: Role.READER,
    owner: Role.READER,
    admin: Role.ADMIN,
  } as const;
  type Who = keyof typeof USERS | 'visitor';
  const WHO: Who[] = ['visitor', ...(Object.keys(USERS) as Who[])];

  const sql = <T = Record<string, unknown>>(text: string, params?: unknown[]) =>
    ctx.dataSource.query<T[]>(text, params);

  beforeAll(async () => {
    ctx = await createTestApp();
    for (const [key, role] of Object.entries(USERS)) {
      const email = `${key.toLowerCase()}@sonder.test`;
      ids[key] = await insertUser(ctx.dataSource, { email, role, name: key });
      tokens[key] = (await login(ctx, email)).accessToken;
    }
    topic = await insertCategory(ctx.dataSource, {
      name: 'Culture',
      slug: 'culture',
    });
  });
  afterAll(() => ctx?.app.close());

  const addMember = (communityId: string, who: string) =>
    sql(
      `INSERT INTO community_members (community_id, user_id) VALUES ($1, $2)`,
      [communityId, ids[who]],
    );
  const addCommunity = async (
    slug: string,
    visibility: 'PUBLIC' | 'PRIVATE',
    people: [string, string, string?][],
  ) => {
    const [{ id }] = await sql<{ id: string }>(
      `INSERT INTO communities (name, slug, description, category_id, visibility, created_by)
       VALUES ($1, $1, 'About', $2, $3, $4) RETURNING id`,
      [slug, topic, visibility, ids.admin],
    );
    for (const [who, role, status] of people) {
      await sql(
        `INSERT INTO community_members (community_id, user_id, role, status) VALUES ($1, $2, $3, $4)`,
        [id, ids[who], role, status ?? 'ACTIVE'],
      );
    }
    return id;
  };

  beforeEach(async () => {
    await sql('DELETE FROM communities');
    await sql('DELETE FROM notifications');
    const people: [string, string, string?][] = [
      ['owner', 'ADMINISTRATOR'],
      ['mod', 'MODERATOR'],
      ['member', 'MEMBER'],
      ['author', 'MEMBER'],
      ['blocked', 'MEMBER', 'BLOCKED'],
    ];
    open = await addCommunity('open', 'PUBLIC', people);
    secret = await addCommunity('secret', 'PRIVATE', people);
    await addCommunity('elsewhere', 'PUBLIC', [['otherMod', 'MODERATOR']]);
  });

  const call = (who: Who, method: Method, path: string, body?: object) => {
    const req = ctx.http()[method](`${API}${path}`);
    if (who !== 'visitor') req.set('Authorization', `Bearer ${tokens[who]}`);
    return body ? req.send(body) : req;
  };
  const write = async (
    communityId: string,
    who: Who = 'author',
    title = 'Night trains',
    body = 'Who has taken the sleeper lately?',
  ) =>
    (
      await call(who, 'post', `/communities/${communityId}/posts`, {
        title,
        body,
      }).expect(201)
    ).body as PostBody;
  const comment = async (
    postId: string,
    who: Who = 'member',
    body = 'Last spring.',
    parentId?: string,
  ) =>
    (
      await call(who, 'post', `/community-posts/${postId}/comments`, {
        body,
        parentId,
      }).expect(201)
    ).body as CommentBody;
  const rows = async (who: Who, path: string) =>
    (await call(who, 'get', path).expect(200)).body as Page<Row>;
  const titles = async (who: Who, path: string) =>
    (await rows(who, path)).data.map((p) => p.title);
  const thread = async (who: Who, postId: string) =>
    (await call(who, 'get', `/community-posts/${postId}/comments`).expect(200))
      .body as Page<CommentBody>;
  const bell = (who: Who) =>
    sql<{ type: string; title: string; link: string }>(
      `SELECT type, title, link FROM notifications WHERE recipient_id = $1 ORDER BY created_at`,
      [ids[who]],
    );
  /** The stored post count, and how far all stored counts are from the real ones. */
  const counts = async (communityId: string) =>
    (
      await sql<{ posts: number; off: number }>(
        `SELECT c.post_count AS posts,
                (ABS(c.post_count - (SELECT COUNT(*) FROM community_posts p
                                      WHERE p.community_id = c.id AND p.state = 'VISIBLE'))
                 + COALESCE((SELECT SUM(ABS(p.comment_count -
                     (SELECT COUNT(*) FROM community_comments m WHERE m.post_id = p.id AND m.state = 'VISIBLE')))
                    FROM community_posts p WHERE p.community_id = c.id), 0))::int AS off
           FROM communities c WHERE c.id = $1`,
        [communityId],
      )
    )[0];

  describe('every endpoint as every kind of user', () => {
    interface Target {
      community: string;
      post: string;
      comment: string;
    }
    // visitor, outsider, blocked, otherMod, editor, member, author, mod, owner, admin
    const table: [
      string,
      Method,
      (t: Target) => string,
      object | undefined,
      number[],
      number[],
    ][] = [
      [
        'read the feed',
        'get',
        (t) => `/communities/${t.community}/posts`,
        undefined,
        [200, 200, 200, 200, 200, 200, 200, 200, 200, 200],
        [403, 403, 403, 403, 403, 200, 200, 200, 200, 200],
      ],
      [
        'write a post',
        'post',
        (t) => `/communities/${t.community}/posts`,
        { title: 'Another', body: 'Text' },
        [401, 403, 403, 403, 403, 201, 201, 201, 201, 403],
        [401, 403, 403, 403, 403, 201, 201, 201, 201, 403],
      ],
      [
        'open a post',
        'get',
        (t) => `/community-posts/${t.post}`,
        undefined,
        [200, 200, 200, 200, 200, 200, 200, 200, 200, 200],
        [404, 404, 404, 404, 404, 200, 200, 200, 200, 200],
      ],
      [
        'edit a post',
        'patch',
        (t) => `/community-posts/${t.post}`,
        { body: 'Changed' },
        [401, 403, 403, 403, 403, 403, 200, 403, 403, 403],
        [401, 404, 404, 404, 404, 403, 200, 403, 403, 403],
      ],
      [
        'delete a post',
        'delete',
        (t) => `/community-posts/${t.post}`,
        undefined,
        [401, 403, 403, 403, 204, 403, 204, 204, 204, 204],
        [401, 404, 404, 404, 404, 403, 204, 204, 204, 204],
      ],
      [
        'hide a post',
        'patch',
        (t) => `/community-posts/${t.post}/moderate`,
        { state: 'HIDDEN' },
        [401, 403, 403, 403, 200, 403, 403, 200, 200, 200],
        [401, 404, 404, 404, 404, 403, 403, 200, 200, 200],
      ],
      [
        'read comments',
        'get',
        (t) => `/community-posts/${t.post}/comments`,
        undefined,
        [200, 200, 200, 200, 200, 200, 200, 200, 200, 200],
        [404, 404, 404, 404, 404, 200, 200, 200, 200, 200],
      ],
      [
        'comment',
        'post',
        (t) => `/community-posts/${t.post}/comments`,
        { body: 'Me too' },
        [401, 403, 403, 403, 403, 201, 201, 201, 201, 403],
        [401, 404, 404, 404, 404, 201, 201, 201, 201, 403],
      ],
      [
        'edit a comment',
        'patch',
        (t) => `/community-comments/${t.comment}`,
        { body: 'Changed' },
        [401, 403, 403, 403, 403, 403, 200, 403, 403, 403],
        [401, 404, 404, 404, 404, 403, 200, 403, 403, 403],
      ],
      [
        'delete a comment',
        'delete',
        (t) => `/community-comments/${t.comment}`,
        undefined,
        [401, 403, 403, 403, 204, 403, 204, 204, 204, 204],
        [401, 404, 404, 404, 404, 403, 204, 204, 204, 204],
      ],
      [
        'hide a comment',
        'patch',
        (t) => `/community-comments/${t.comment}/moderate`,
        { state: 'HIDDEN' },
        [401, 403, 403, 403, 200, 403, 403, 200, 200, 200],
        [401, 404, 404, 404, 404, 403, 403, 200, 200, 200],
      ],
    ];

    describe.each(['public', 'private'])('%s community', (kind) => {
      it.each(table)(
        '%s',
        async (_name, method, path, body, forPublic, forPrivate) => {
          const community = kind === 'public' ? open : secret;
          const got: number[] = [];
          for (const who of WHO) {
            await sql('DELETE FROM community_posts');
            await sql('UPDATE communities SET post_count = 0');
            const post = await write(community);
            const c = await comment(post.id, 'author', 'Mine');
            const target = { community, post: post.id, comment: c.id };
            const res = await call(who, method, path(target), body);
            if (res.status >= 400) {
              expectErrorShape(res.body, res.status);
              expect(JSON.stringify(res.body)).not.toMatch(/Night trains/);
            }
            got.push(res.status);
          }
          expect(got).toEqual(kind === 'public' ? forPublic : forPrivate);
          expect((await counts(community)).off).toBe(0);
        },
      );
    });

    it('refuses a bad token on public reads', async () => {
      const post = await write(open);
      for (const path of [
        `/community-posts/${post.id}`,
        `/community-posts/${post.id}/comments`,
        `/communities/${open}/posts`,
        '/community-posts',
      ]) {
        await ctx
          .http()
          .get(`${API}${path}`)
          .set('Authorization', 'Bearer not-a-token')
          .expect(401);
      }
    });
  });

  describe('posts', () => {
    it('stores clean plain text and shows author, dates and rights', async () => {
      const post = await write(
        open,
        'author',
        '  A \n title  ',
        ' <b>Hi</b>\r\n\r\n\r\n\r\nthere\u0000 ',
      );
      expect(post).toMatchObject({
        title: 'A title',
        body: '<b>Hi</b>\n\nthere',
        state: 'VISIBLE',
        author: { id: ids.author, name: 'author' },
        community: { slug: 'open' },
        createdAt: expect.any(String) as string,
        editedAt: null,
        can: { comment: true, edit: true, remove: true, moderate: false },
      });
      const seen = (await call('visitor', 'get', `/community-posts/${post.id}`))
        .body as PostBody;
      expect(Object.values(seen.can)).toEqual([false, false, false, false]);
      const detail = await call('mod', 'get', '/communities/open');
      expect(detail.body).toMatchObject({
        postCount: 1,
        can: { takePart: true, moderate: true },
      });
    });

    it('rejects bad input', async () => {
      for (const body of [
        {},
        { title: 'ab', body: 'x' },
        { title: 'x'.repeat(151), body: 'x' },
        { title: 'Fine', body: ' \n ' },
        { title: 'Fine', body: 'x'.repeat(5001) },
        { title: 'Fine', body: ['x'] },
        { title: 'Fine', body: 'x', state: 'HIDDEN' },
        { title: 'Fine', body: 'x', authorId: ids.owner },
      ]) {
        const res = await call(
          'author',
          'post',
          `/communities/${open}/posts`,
          body,
        );
        expect([body, res.status]).toEqual([body, 400]);
      }
      await write(open, 'author', 'x'.repeat(150), 'x'.repeat(5000));
      const post = await write(open);
      for (const body of [{ title: null }, { body: '' }, { state: 'HIDDEN' }]) {
        const res = await call(
          'author',
          'patch',
          `/community-posts/${post.id}`,
          body,
        );
        expect([body, res.status]).toEqual([body, 400]);
      }
      for (const path of [
        '/community-posts?sort=best',
        '/community-posts?communityId=open',
        '/community-posts?limit=51',
        `/communities/${open}/posts?page=0`,
      ]) {
        await call('member', 'get', path).expect(400);
      }
      for (const id of ['nope', randomUUID()]) {
        await call('member', 'get', `/community-posts/${id}`).expect(404);
        await call('member', 'get', `/communities/${id}/posts`).expect(404);
        await call('member', 'post', `/communities/${id}/posts`, {
          title: 'Fine',
          body: 'x',
        }).expect(404);
      }
    });

    it('edits only what was sent, and marks it once something changed', async () => {
      const post = await write(open);
      const path = `/community-posts/${post.id}`;
      const same = await call('author', 'patch', path, {
        title: post.title as string,
      });
      expect((same.body as PostBody).editedAt).toBeNull();
      const res = await call('author', 'patch', path, { title: 'Day trains' });
      expect(res.body).toMatchObject({
        title: 'Day trains',
        body: post.body,
        editedAt: expect.any(String) as string,
      });
      // The search index follows.
      expect(await titles('visitor', '/community-posts?q=night')).toEqual([]);
    });

    it('turns repeated submissions into one post, also when they arrive together', async () => {
      const path = `/communities/${open}/posts`;
      const body = { title: 'Once', body: 'Only once please' };
      const all = await Promise.all(
        Array.from({ length: 5 }, () => call('author', 'post', path, body)),
      );
      expect(all.map((r) => r.status)).toEqual([201, 201, 201, 201, 201]);
      expect(new Set(all.map((r) => (r.body as PostBody).id)).size).toBe(1);
      // Someone else, other words, or much later is a new post.
      await call('member', 'post', path, body).expect(201);
      await write(open, 'author', 'Once', 'Other words');
      await sql(
        `UPDATE community_posts SET created_at = now() - interval '6 minutes'`,
      );
      await call('author', 'post', path, body).expect(201);
      expect(await counts(open)).toEqual({ posts: 4, off: 0 });
    });

    it('hides and restores: moderators see the text, others a notice, lists nothing', async () => {
      const post = await write(open);
      await comment(post.id);
      const path = `/community-posts/${post.id}`;
      const feed = `/communities/${open}/posts`;
      await call('mod', 'patch', `${path}/moderate`, {
        state: 'HIDDEN',
      }).expect(200);
      for (const who of ['visitor', 'author', 'member'] as const) {
        const seen = await call(who, 'get', path).expect(200);
        expect(seen.body).toMatchObject({
          state: 'HIDDEN',
          title: null,
          body: null,
        });
        await call(who, 'get', `${path}/comments`).expect(404);
        expect(await titles(who, feed)).toEqual([]);
      }
      const forMod = await call('mod', 'get', path);
      expect(forMod.body).toMatchObject({ title: 'Night trains' });
      expect((await thread('mod', post.id)).meta.total).toBe(1);
      expect((await rows('mod', feed)).data).toMatchObject([
        { state: 'HIDDEN' },
      ]);
      // Search never returns hidden posts, to moderators either.
      expect(await titles('mod', '/community-posts?q=trains')).toEqual([]);
      await call('author', 'patch', path, { body: 'Sneaky' }).expect(409);
      await call('member', 'post', `${path}/comments`, {
        body: 'Hi',
      }).expect(409);
      expect((await counts(open)).posts).toBe(0);
      await call('mod', 'patch', `${path}/moderate`, {
        state: 'VISIBLE',
      }).expect(200);
      expect(await titles('visitor', feed)).toEqual(['Night trains']);
      expect(await counts(open)).toEqual({ posts: 1, off: 0 });
    });

    it('deletes: gone for everyone, and only once', async () => {
      const post = await write(open);
      const path = `/community-posts/${post.id}`;
      const c = await comment(post.id);
      const both = await Promise.all([
        call('author', 'delete', path),
        call('mod', 'delete', path),
      ]);
      expect(both.map((r) => r.status).sort()).toEqual([204, 404]);
      for (const who of ['author', 'mod', 'admin'] as const) {
        await call(who, 'get', path).expect(404);
        await call(who, 'get', `${path}/comments`).expect(404);
      }
      await call('mod', 'patch', `${path}/moderate`, {
        state: 'VISIBLE',
      }).expect(404);
      await call('member', 'delete', `/community-comments/${c.id}`).expect(404);
      expect(await counts(open)).toEqual({ posts: 0, off: 0 });
    });

    it('lets people who left delete what they wrote, but not change it', async () => {
      for (const community of [open, secret]) {
        const post = await write(community);
        const mine = await comment(post.id, 'author', 'Mine');
        await sql(
          `DELETE FROM community_members WHERE user_id = $1 AND community_id = $2`,
          [ids.author, community],
        );
        const own = [
          `/community-comments/${mine.id}`,
          `/community-posts/${post.id}`,
        ];
        for (const path of own) {
          await call('author', 'patch', path, { body: 'New' }).expect(403);
          await call('author', 'delete', path).expect(204);
        }
      }
    });

    it('keeps an archived community readable, and lets moderators clean it up', async () => {
      const post = await write(open);
      const c = await comment(post.id);
      await sql(`UPDATE communities SET archived_at = now() WHERE id = $1`, [
        open,
      ]);
      const attempts: [Who, Method, string, object][] = [
        [
          'author',
          'post',
          `/communities/${open}/posts`,
          { title: 'New', body: 'x' },
        ],
        ['author', 'patch', `/community-posts/${post.id}`, { body: 'x' }],
        [
          'member',
          'post',
          `/community-posts/${post.id}/comments`,
          { body: 'x' },
        ],
        ['member', 'patch', `/community-comments/${c.id}`, { body: 'x' }],
      ];
      for (const attempt of attempts) {
        const res = await call(...attempt);
        expectErrorShape(res.body, 409, 'COMMUNITY_ARCHIVED');
      }
      const seen = await call('author', 'get', `/community-posts/${post.id}`);
      expect((seen.body as PostBody).can).toMatchObject({
        comment: false,
        edit: false,
      });
      await call('mod', 'delete', `/community-comments/${c.id}`).expect(204);
      await call('mod', 'patch', `/community-posts/${post.id}/moderate`, {
        state: 'HIDDEN',
      }).expect(200);
    });

    it('limits posts and comments per person', async () => {
      const post = await write(open);
      const busy = 'busy' as Who;
      const email = 'busy@sonder.test';
      ids.busy = await insertUser(ctx.dataSource, { email, role: Role.READER });
      tokens.busy = (await login(ctx, email)).accessToken;
      await addMember(open, 'busy');
      process.env.THROTTLE_COMMUNITY_POST_LIMIT = '2';
      process.env.THROTTLE_COMMUNITY_COMMENT_LIMIT = '2';
      try {
        const got: number[][] = [];
        for (let i = 0; i < 3; i++) {
          const p = await call(busy, 'post', `/communities/${open}/posts`, {
            title: `Post ${i}`,
            body: 'x',
          });
          const c = await call(
            busy,
            'post',
            `/community-posts/${post.id}/comments`,
            { body: `c${i}` },
          );
          got.push([p.status, c.status]);
        }
        expect(got).toEqual([
          [201, 201],
          [201, 201],
          [429, 429],
        ]);
      } finally {
        process.env.THROTTLE_COMMUNITY_POST_LIMIT = '10000';
        process.env.THROTTLE_COMMUNITY_COMMENT_LIMIT = '10000';
      }
    });
  });

  describe('comments', () => {
    it('lists newest first with one level of replies, oldest first', async () => {
      const post = await write(open);
      const first = await comment(post.id, 'member', 'First');
      await comment(post.id, 'mod', 'Second');
      const reply = await comment(post.id, 'author', 'Reply A', first.id);
      await comment(post.id, 'member', 'Reply B', first.id);
      const list = await thread('visitor', post.id);
      expect(
        list.data.map((c) => [c.body, c.replies.map((r) => r.body)]),
      ).toEqual([
        ['Second', []],
        ['First', ['Reply A', 'Reply B']],
      ]);

      // No replies to replies, to another post's comment, or to nothing.
      const other = await write(open, 'author', 'Other');
      for (const [postId, parentId] of [
        [post.id, reply.id],
        [other.id, first.id],
        [post.id, randomUUID()],
      ]) {
        const res = await call(
          'member',
          'post',
          `/community-posts/${postId}/comments`,
          { body: 'No', parentId },
        );
        expectErrorShape(res.body, 400, 'INVALID_PARENT');
      }
      await expect(
        sql(
          `INSERT INTO community_comments (post_id, author_id, parent_id, body) VALUES ($1, $2, $3, 'x')`,
          [post.id, ids.member, reply.id],
        ),
      ).rejects.toThrow(/top-level/);
      expect(await counts(open)).toEqual({ posts: 2, off: 0 });
    });

    it('pages without repeating or skipping', async () => {
      const post = await write(open);
      await sql(
        `INSERT INTO community_comments (post_id, author_id, body)
         SELECT $1, $2, 'c' || g FROM generate_series(1, 7) g`,
        [post.id, ids.member],
      );
      const seen: string[] = [];
      for (const p of [1, 2, 3]) {
        const res = await call(
          'visitor',
          'get',
          `/community-posts/${post.id}/comments?limit=3&page=${p}`,
        );
        const body = res.body as Page<CommentBody>;
        expect(body.meta).toMatchObject({ total: 7, totalPages: 3 });
        seen.push(...body.data.map((c) => c.id));
      }
      expect([seen.length, new Set(seen).size]).toEqual([7, 7]);
    });

    it('turns repeated submissions into one comment and one notification', async () => {
      const post = await write(open);
      const all = await Promise.all(
        Array.from({ length: 4 }, () => comment(post.id, 'member', 'Same')),
      );
      expect(new Set(all.map((c) => c.id)).size).toBe(1);
      expect((await thread('visitor', post.id)).meta.total).toBe(1);
      expect(await bell('author')).toHaveLength(1);
      // The same words as a reply are something else.
      const reply = await comment(post.id, 'member', 'Same', all[0].id);
      expect(reply.id).not.toBe(all[0].id);
      expect(await counts(open)).toEqual({ posts: 1, off: 0 });
    });

    it('edits, hides, restores and deletes', async () => {
      const post = await write(open);
      const c = await comment(post.id);
      const reply = await comment(post.id, 'author', 'Nice', c.id);
      const path = `/community-comments/${c.id}`;
      const edited = await call('member', 'patch', path, {
        body: ' Last winter. ',
      });
      expect(edited.body).toMatchObject({
        body: 'Last winter.',
        editedAt: expect.any(String) as string,
      });
      await call('member', 'patch', path, { body: ' ' }).expect(400);

      const moderate = (state: string) =>
        call('mod', 'patch', `${path}/moderate`, { state });
      const shown = async (who: Who) => (await thread(who, post.id)).data[0];
      const hidden = await moderate('HIDDEN').expect(200);
      expect(hidden.body).toMatchObject({
        state: 'HIDDEN',
        body: 'Last winter.',
      });
      expect(await shown('member')).toMatchObject({
        state: 'HIDDEN',
        body: null,
        replies: [{ body: 'Nice' }],
      });
      expect((await shown('owner')).body).toBe('Last winter.');
      await call('member', 'patch', path, { body: 'x' }).expect(409);
      await moderate('VISIBLE').expect(200);
      await moderate('DELETED').expect(400);

      await call('member', 'delete', path).expect(204);
      expect(await shown('mod')).toMatchObject({
        state: 'DELETED',
        body: null,
      });
      await call('author', 'delete', `/community-comments/${reply.id}`).expect(
        204,
      );
      expect((await thread('mod', post.id)).data).toEqual([]);
      expect(await counts(open)).toEqual({ posts: 1, off: 0 });
    });

    it('records moderation under the community name, without any text', async () => {
      const post = await write(secret, 'author', 'Hush title', 'Hush body');
      const c = await comment(post.id, 'member', 'Hush comment');
      await sql(`DELETE FROM activity_logs`);
      const state = { state: 'HIDDEN' };
      await call(
        'mod',
        'patch',
        `/community-comments/${c.id}/moderate`,
        state,
      ).expect(200);
      await call(
        'mod',
        'patch',
        `/community-posts/${post.id}/moderate`,
        state,
      ).expect(200);
      await call('owner', 'delete', `/community-posts/${post.id}`).expect(204);
      const log = (await call('admin', 'get', '/admin/activity-logs')).body as {
        data: { action: string; entityTitle: string }[];
      };
      expect(log.data.map((r) => [r.action, r.entityTitle])).toEqual([
        ['COMMUNITY_POST_DELETED', 'secret'],
        ['COMMUNITY_POST_HIDDEN', 'secret'],
        ['COMMUNITY_COMMENT_HIDDEN', 'secret'],
      ]);
      expect(JSON.stringify(log)).not.toMatch(/hush/i);
    });
  });

  describe('notifications', () => {
    it('tells the post author and the person answered, once each, never yourself', async () => {
      const post = await write(open);
      const first = await comment(post.id, 'member');
      const link = (c: CommentBody) =>
        `/communities/open/posts/${post.id}#comment-${c.id}`;
      expect(await bell('author')).toEqual([
        {
          type: 'NEW_COMMENT',
          title: 'member commented on your post in open',
          link: link(first),
        },
      ]);
      const reply = await comment(post.id, 'mod', 'Same here', first.id);
      expect(await bell('member')).toEqual([
        {
          type: 'COMMENT_REPLY',
          title: 'mod replied to your comment in open',
          link: link(reply),
        },
      ]);

      // Replying to the post author's own comment: one notification, not two.
      const own = await comment(post.id, 'author', 'Thanks all');
      await comment(post.id, 'member', 'Welcome', own.id);
      expect((await bell('author')).map((n) => n.type)).toEqual([
        'NEW_COMMENT',
        'NEW_COMMENT',
        'COMMENT_REPLY',
      ]);
      // Editing and moderating tell nobody.
      await call('author', 'patch', `/community-comments/${own.id}`, {
        body: 'Thank you all',
      }).expect(200);
      await call('mod', 'patch', `/community-comments/${own.id}/moderate`, {
        state: 'HIDDEN',
      }).expect(200);
      expect(await bell('author')).toHaveLength(3);
      expect(await bell('mod')).toEqual([]);
    });

    it('leads to a comment the recipient can open', async () => {
      const post = await write(secret);
      const c = await comment(post.id);
      const inbox = (await call('author', 'get', '/notifications')).body as {
        data: { link: string }[];
      };
      expect(inbox.data.map((n) => n.link)).toEqual([
        `/communities/secret/posts/${post.id}#comment-${c.id}`,
      ]);
      const list = await thread('author', post.id);
      expect(list.data.map((x) => x.id)).toEqual([c.id]);
    });

    it('skips people who left, are blocked or have no active account', async () => {
      const post = await write(secret);
      const c = await comment(post.id, 'member');
      const other = await write(secret, 'owner', 'Owner post');
      await sql('DELETE FROM notifications');
      await sql(
        `UPDATE community_members SET status = 'BLOCKED' WHERE user_id = $1`,
        [ids.author],
      );
      await sql(`DELETE FROM community_members WHERE user_id = $1`, [
        ids.member,
      ]);
      await comment(post.id, 'mod', 'Anyone?', c.id);
      await sql(`UPDATE users SET is_active = false WHERE id = $1`, [
        ids.owner,
      ]);
      await comment(other.id, 'mod');
      await sql(`UPDATE users SET is_active = true WHERE id = $1`, [ids.owner]);
      expect(await sql('SELECT * FROM notifications')).toEqual([]);
    });

    it('never quotes the post or the comment', async () => {
      const post = await write(secret, 'author', 'Hush title', 'Hush body');
      const c = await comment(post.id, 'member', 'Hush comment');
      await comment(post.id, 'mod', 'Hush reply', c.id);
      const stored = await sql('SELECT * FROM notifications');
      expect(stored).toHaveLength(3);
      expect(JSON.stringify(stored)).not.toMatch(/hush/i);
    });
  });

  describe('feed and search', () => {
    it('finds words in titles and text, filters by community, marks the match', async () => {
      await write(open, 'author', 'Sleeper trains', 'Going north.');
      await write(open, 'author', 'Going north', 'By the sleeper «train».');
      await write(open, 'author', 'Cooking', 'Soup.');
      const rail = await addCommunity('rail', 'PUBLIC', [['author', 'MEMBER']]);
      await write(rail, 'author', 'Rail news', 'A new train.');

      // Title matches rank first; word endings don't matter.
      const find = (query: string) =>
        titles('visitor', `/community-posts?${query}`);
      expect(await find('q=sleeper')).toEqual([
        'Sleeper trains',
        'Going north',
      ]);
      expect((await find('q=train')).sort()).toEqual([
        'Going north',
        'Rail news',
        'Sleeper trains',
      ]);
      expect(await find(`q=train&communityId=${rail}`)).toEqual(['Rail news']);
      expect(
        (await rows('visitor', `/communities/${open}/posts?q=train`)).meta
          .total,
      ).toBe(2);
      expect(await find('q=volcano')).toEqual([]);
      // Odd input is only ever words.
      for (const q of ["'; DROP TABLE x --", '"', '%', '&|!()', '\u0000']) {
        await find(`q=${encodeURIComponent(q)}`);
      }
      const newest = await rows(
        'visitor',
        '/community-posts?q=sleeper&sort=newest',
      );
      expect(newest.data[0].headline).toBe('By the «sleeper» ‹train›.');
    });

    it('sorts by newest or latest comment and pages without gaps', async () => {
      const old = await write(open, 'author', 'Old');
      await sql(
        `UPDATE community_posts SET created_at = now() - interval '2 days', last_activity_at = now() - interval '2 days'`,
      );
      await write(open, 'author', 'New');
      const feed = `/communities/${open}/posts`;
      expect(await titles('visitor', feed)).toEqual(['New', 'Old']);
      await comment(old.id);
      expect(await titles('visitor', `${feed}?sort=active`)).toEqual([
        'Old',
        'New',
      ]);
      await sql(
        `INSERT INTO community_posts (community_id, author_id, title, body)
         SELECT $1, $2, 'Post ' || g, 'x' FROM generate_series(1, 9) g`,
        [open, ids.author],
      );
      const seen: string[] = [];
      for (const p of [1, 2, 3]) {
        const res = await rows('visitor', `${feed}?limit=4&page=${p}`);
        expect(res.meta).toMatchObject({ total: 11, totalPages: 3 });
        seen.push(...res.data.map((r) => r.id));
      }
      expect(new Set(seen).size).toBe(11);
      expect((await rows('visitor', `${feed}?page=9`)).data).toEqual([]);
    });

    it('never shows private posts, or that they exist, to people outside', async () => {
      const post = await write(secret, 'author', 'Zebra plan', 'Zebra text');
      await comment(post.id, 'member', 'Zebra comment');
      await write(open, 'author', 'Zebra in public', 'Fine');
      const inside: Who[] = ['member', 'author', 'mod', 'owner', 'admin'];
      for (const who of WHO) {
        const all = await rows(who, '/community-posts?q=zebra');
        const only = await rows(
          who,
          `/community-posts?q=zebra&communityId=${secret}`,
        );
        const browse = await rows(who, '/community-posts');
        // The list rule and the single-post rule agree for everyone.
        const opened = await call(who, 'get', `/community-posts/${post.id}`);
        expect([
          who,
          all.meta.total,
          only.meta.total,
          browse.meta.total,
          opened.status,
        ]).toEqual(
          inside.includes(who) ? [who, 2, 1, 2, 200] : [who, 1, 0, 1, 404],
        );
        if (inside.includes(who)) continue;

        for (const path of [
          '/communities',
          '/communities/secret',
          '/community-posts',
          '/articles?q=zebra',
          '/search/facets?q=zebra',
          `/users/${ids.author}`,
        ]) {
          const res = await call(who, 'get', path);
          expect(JSON.stringify(res.body)).not.toMatch(
            /zebra (plan|text|comment)/i,
          );
        }
        const directory = (await call(who, 'get', '/communities'))
          .body as Page<{
          slug: string;
          postCount: number | null;
        }>;
        expect(
          directory.data.find((c) => c.slug === 'secret')?.postCount,
        ).toBeNull();
      }
    });
  });

  it('leaves articles, their comments and accounts alone when a community row is deleted', async () => {
    const article = await insertArticle(ctx.dataSource, {
      authorId: ids.author,
      title: 'A story',
      slug: 'a-story',
      status: ArticleStatus.PUBLISHED,
      categoryId: topic,
    });
    await call('member', 'post', `/articles/${article}/comments`, {
      body: 'On the story',
    }).expect(201);
    const post = await write(open);
    await comment(post.id);
    const kept = () =>
      sql(`SELECT (SELECT COUNT(*) FROM users) u, (SELECT COUNT(*) FROM articles) a,
                  (SELECT COUNT(*) FROM comments) c`);
    const before = await kept();
    await sql(`DELETE FROM communities WHERE id = $1`, [open]);
    expect(await kept()).toEqual(before);
    expect(await sql(`SELECT 1 FROM community_comments`)).toEqual([]);
  });
});
