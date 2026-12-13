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
  LoginResult,
  TestContext,
} from './utils/test-app';

interface CommentBody {
  id: string;
  body: string | null;
  state: string;
  author: { id: string; name: string; avatarUrl: string | null };
  parentId: string | null;
  createdAt: string;
  updatedAt: string;
  replies: CommentBody[];
}

interface Page<T> {
  data: T[];
  meta: { page: number; limit: number; total: number; totalPages: number };
}

interface ModerationItem {
  id: string;
  body: string;
  state: string;
  article: { id: string; title: string; slug: string | null };
  moderatedBy: { id: string; name: string } | null;
  moderatedAt: string | null;
}

interface ErrorBody {
  error: string;
  message: string;
  details?: { field: string; message: string }[];
}

const MISSING = '00000000-0000-4000-8000-000000000000';

/** FR-06 (comments, editorial feedback, moderation) and likes (docs/04 §4, §8). */
describe('Comments, feedback, moderation and likes (e2e)', () => {
  let ctx: TestContext;
  const ids: Record<string, string> = {};
  const sessions: Record<string, LoginResult> = {};
  let categoryId: string;
  let published: string;
  let published2: string;
  let draft: string;
  let inReview: string;

  beforeAll(async () => {
    ctx = await createTestApp();
    for (const [key, role] of [
      ['admin', Role.ADMIN],
      ['editor', Role.EDITOR],
      ['editor2', Role.EDITOR],
      ['writer', Role.WRITER],
      ['writer2', Role.WRITER],
      ['reader', Role.READER],
      ['reader2', Role.READER],
      ['spammer', Role.READER],
    ] as const) {
      ids[key] = await insertUser(ctx.dataSource, {
        email: `${key}@sonder.test`,
        role,
        name: `Test ${key}`,
      });
      sessions[key] = await login(ctx, `${key}@sonder.test`);
    }
    categoryId = await insertCategory(ctx.dataSource, {
      name: 'Technology',
      slug: 'tech',
    });
    published = await insertArticle(ctx.dataSource, {
      authorId: ids.writer,
      title: 'Open for comments',
      status: ArticleStatus.PUBLISHED,
      categoryId,
      slug: 'open-for-comments',
    });
    published2 = await insertArticle(ctx.dataSource, {
      authorId: ids.writer2,
      title: 'Another published piece',
      status: ArticleStatus.PUBLISHED,
      categoryId,
      slug: 'another-published-piece',
    });
    draft = await insertArticle(ctx.dataSource, {
      authorId: ids.writer,
      title: 'Still a draft',
    });
    inReview = await insertArticle(ctx.dataSource, {
      authorId: ids.writer,
      title: 'Waiting for an editor',
      status: ArticleStatus.UNDER_REVIEW,
      categoryId,
    });
    await ctx.dataSource.query(
      'UPDATE articles SET submitted_at = now() WHERE id = $1',
      [inReview],
    );
  });

  afterAll(async () => {
    await ctx?.app.close();
  });

  const auth = (key: string) => ({
    Authorization: `Bearer ${sessions[key].accessToken}`,
  });

  const post = (articleId: string, body: unknown, who = 'reader') =>
    ctx
      .http()
      .post(`${API}/articles/${articleId}/comments`)
      .set(auth(who))
      .send(body as object);

  const feedback = (articleId: string, body: unknown, who: string) =>
    ctx
      .http()
      .post(`${API}/articles/${articleId}/feedback`)
      .set(auth(who))
      .send(body as object);

  const list = async (articleId: string, query = '') =>
    (
      await ctx
        .http()
        .get(`${API}/articles/${articleId}/comments${query}`)
        .expect(200)
    ).body as Page<CommentBody>;

  const counts = async (articleId: string) => {
    const rows: { comment_count: number; like_count: number }[] =
      await ctx.dataSource.query(
        'SELECT comment_count, like_count FROM articles WHERE id = $1',
        [articleId],
      );
    return rows[0];
  };

  /** comment_count must always equal the number of VISIBLE PUBLIC comments. */
  const expectCountConsistent = async (articleId: string) => {
    const rows: { n: number }[] = await ctx.dataSource.query(
      `SELECT count(*)::int AS n FROM comments
        WHERE article_id = $1 AND type = 'PUBLIC' AND state = 'VISIBLE'`,
      [articleId],
    );
    expect((await counts(articleId)).comment_count).toBe(rows[0].n);
  };

  type NotificationRow = {
    type: string;
    title: string;
    link: string;
    article_id: string;
  };
  const notificationsOf = (userId: string) =>
    ctx.dataSource.query<NotificationRow[]>(
      `SELECT type, title, link, article_id FROM notifications
        WHERE recipient_id = $1 ORDER BY created_at, id`,
      [userId],
    );

  const clearNotifications = () =>
    ctx.dataSource.query('DELETE FROM notifications');

  // ------------------------------------------------------------ posting

  describe('POST /articles/:id/comments', () => {
    it('is closed (409 COMMENTS_CLOSED) on articles that are not published', async () => {
      for (const id of [draft, inReview]) {
        const res = await post(id, { body: 'Hello' }).expect(409);
        expectErrorShape(res.body, 409, 'COMMENTS_CLOSED');
      }
      expect((await counts(draft)).comment_count).toBe(0);
    });

    it('404 for a missing article, 401 when not logged in', async () => {
      await post(MISSING, { body: 'Hello' }).expect(404);
      await ctx
        .http()
        .post(`${API}/articles/${published}/comments`)
        .send({ body: 'Hello' })
        .expect(401);
    });

    it('validates the body: trimmed, 1–2000 chars, control chars stripped, plain text', async () => {
      const blank = await post(published, { body: '   \n ' }).expect(400);
      expectErrorShape(blank.body, 400, 'VALIDATION_ERROR');
      expect((blank.body as ErrorBody).details?.[0].field).toBe('body');
      await post(published, { body: 'x'.repeat(2001) }).expect(400);
      await post(published, {}).expect(400);
      await post(published, { body: 42 }).expect(400);
      await post(published, { body: 'ok', state: 'HIDDEN' }).expect(400);

      const res = await post(published, {
        body: `  <b>bold</b>\u0000 claim\r\nsecond line  `,
      }).expect(201);
      const c = res.body as CommentBody;
      expect(c.body).toBe('<b>bold</b> claim\nsecond line');
      await post(published, { body: ` ${'y'.repeat(2000)} ` }).expect(201);
      await ctx.dataSource.query('DELETE FROM comments');
      await ctx.dataSource.query(
        'UPDATE articles SET comment_count = 0 WHERE id = $1',
        [published],
      );
    });

    it('creates a comment, bumps comment_count and notifies the article author', async () => {
      await clearNotifications();
      const res = await post(published, { body: 'Great piece.' }).expect(201);
      const c = res.body as CommentBody;
      expect(c).toEqual({
        id: expect.any(String),
        body: 'Great piece.',
        state: 'VISIBLE',
        author: { id: ids.reader, name: 'Test reader', avatarUrl: null },
        parentId: null,
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
        replies: [],
      });
      expect((await counts(published)).comment_count).toBe(1);
      const forAuthor = await notificationsOf(ids.writer);
      expect(forAuthor).toEqual([
        expect.objectContaining({
          type: 'NEW_COMMENT',
          title: 'New comment on Open for comments',
          link: `/article/open-for-comments#comment-${c.id}`,
          article_id: published,
        }),
      ]);
      expect(await notificationsOf(ids.reader)).toEqual([]);
    });

    it('does not notify an author commenting on their own article', async () => {
      await clearNotifications();
      await post(published, { body: 'Author here.' }, 'writer').expect(201);
      expect(await notificationsOf(ids.writer)).toEqual([]);
      await expectCountConsistent(published);
    });
  });

  // ------------------------------------------------------------ replies

  describe('replies', () => {
    let top: CommentBody;
    let reply: CommentBody;

    beforeAll(async () => {
      top = (await post(published, { body: 'Top-level question?' }).expect(201))
        .body as CommentBody;
    });

    it('replies to a top-level comment and notifies parent author and article author', async () => {
      await clearNotifications();
      reply = (
        await post(
          published,
          { body: 'An answer.', parentId: top.id },
          'writer2',
        ).expect(201)
      ).body as CommentBody;
      expect(reply.parentId).toBe(top.id);
      expect((await notificationsOf(ids.reader)).map((n) => n.type)).toEqual([
        'COMMENT_REPLY',
      ]);
      expect((await notificationsOf(ids.writer)).map((n) => n.type)).toEqual([
        'NEW_COMMENT',
      ]);
      expect(await notificationsOf(ids.writer2)).toEqual([]);
      await expectCountConsistent(published);
    });

    it('a reply by the article author notifies the parent author only once', async () => {
      await clearNotifications();
      await post(
        published,
        { body: 'Thanks for reading.', parentId: top.id },
        'writer',
      ).expect(201);
      expect((await notificationsOf(ids.reader)).map((n) => n.type)).toEqual([
        'COMMENT_REPLY',
      ]);
      expect(await notificationsOf(ids.writer)).toEqual([]);
    });

    it('rejects replies to replies (one level deep) with 400 INVALID_PARENT', async () => {
      const res = await post(published, {
        body: 'Nested',
        parentId: reply.id,
      }).expect(400);
      expectErrorShape(res.body, 400, 'INVALID_PARENT');
    });

    it('rejects parents from another article, missing parents and bad ids', async () => {
      const res = await post(published2, {
        body: 'Wrong thread',
        parentId: top.id,
      }).expect(400);
      expectErrorShape(res.body, 400, 'INVALID_PARENT');
      await post(published, { body: 'x', parentId: MISSING }).expect(400);
      await post(published, { body: 'x', parentId: 'not-a-uuid' }).expect(400);
    });

    it('the database also refuses a nested reply', async () => {
      await expect(
        ctx.dataSource.query(
          `INSERT INTO comments (article_id, author_id, parent_id, body)
           VALUES ($1, $2, $3, 'sneaky')`,
          [published, ids.reader, reply.id],
        ),
      ).rejects.toThrow(/top-level comment/);
    });

    it('lists top-level newest first with replies oldest first (public, paginated)', async () => {
      const page = await list(published, '?limit=50');
      expect(page.meta).toEqual(
        expect.objectContaining({ page: 1, limit: 50 }),
      );
      expect(page.data[0].id).toBe(top.id);
      expect(page.data[0].replies.map((r) => r.body)).toEqual([
        'An answer.',
        'Thanks for reading.',
      ]);
      const times = page.data.map((c) => Date.parse(c.createdAt));
      expect([...times].sort((a, b) => b - a)).toEqual(times);
      expect(page.data.every((c) => c.parentId === null)).toBe(true);

      const first = await list(published, '?limit=1&page=2');
      expect(first.data).toHaveLength(1);
      expect(first.meta.total).toBe(page.meta.total);
    });

    it('404 for comments on an unpublished or missing article', async () => {
      await ctx.http().get(`${API}/articles/${draft}/comments`).expect(404);
      await ctx.http().get(`${API}/articles/${MISSING}/comments`).expect(404);
      await ctx.http().get(`${API}/articles/nope/comments`).expect(404);
    });
  });

  // ------------------------------------------------------------ feedback

  describe('editorial feedback', () => {
    it('is 404 for readers and other writers (read and write)', async () => {
      for (const who of ['reader', 'writer2']) {
        const res = await feedback(inReview, { body: 'Hi' }, who).expect(404);
        expectErrorShape(res.body, 404, 'NOT_FOUND');
        await ctx
          .http()
          .get(`${API}/articles/${inReview}/feedback`)
          .set(auth(who))
          .expect(404);
      }
      await ctx.http().get(`${API}/articles/${inReview}/feedback`).expect(401);
    });

    it('the author and staff can post on any status; it never touches comment_count', async () => {
      await clearNotifications();
      // An editor opens the review: they become "an editor who reviewed it".
      await ctx
        .http()
        .post(`${API}/articles/${inReview}/review/start`)
        .set(auth('editor'))
        .expect(200);
      await clearNotifications();

      const fromAuthor = (
        await feedback(
          inReview,
          { body: 'Is the intro too long?' },
          'writer',
        ).expect(201)
      ).body as CommentBody;
      expect(fromAuthor.state).toBe('VISIBLE');
      expect(await notificationsOf(ids.editor)).toEqual([
        expect.objectContaining({
          type: 'NEW_COMMENT',
          link: `/editor/review/${inReview}`,
        }),
      ]);
      expect(await notificationsOf(ids.editor2)).toEqual([]);

      await clearNotifications();
      await feedback(
        inReview,
        {
          body: 'A little. Cut the second paragraph.',
          parentId: fromAuthor.id,
        },
        'editor',
      ).expect(201);
      expect(await notificationsOf(ids.writer)).toEqual([
        expect.objectContaining({
          type: 'COMMENT_REPLY',
          link: `/write/${inReview}`,
        }),
      ]);

      await feedback(draft, { body: 'Note to self' }, 'writer').expect(201);
      await feedback(
        published,
        { body: 'Post-publication note' },
        'admin',
      ).expect(201);
      expect((await counts(inReview)).comment_count).toBe(0);
      await expectCountConsistent(published);
    });

    it('lists the thread oldest first for the author and staff; public list excludes it', async () => {
      for (const who of ['writer', 'editor', 'editor2', 'admin']) {
        const res = await ctx
          .http()
          .get(`${API}/articles/${inReview}/feedback`)
          .set(auth(who))
          .expect(200);
        const thread = res.body as CommentBody[];
        expect(thread).toHaveLength(1);
        expect(thread[0].body).toBe('Is the intro too long?');
        expect(thread[0].replies).toHaveLength(1);
      }
      const page = await list(published, '?limit=50');
      expect(page.data.some((c) => c.body === 'Post-publication note')).toBe(
        false,
      );
    });

    it('a public comment cannot answer a feedback comment', async () => {
      const thread = (
        await ctx
          .http()
          .get(`${API}/articles/${published}/feedback`)
          .set(auth('admin'))
          .expect(200)
      ).body as CommentBody[];
      await post(published, {
        body: 'Cross-thread',
        parentId: thread[0].id,
      }).expect(400);
    });

    it('404 for a deleted article', async () => {
      const gone = await insertArticle(ctx.dataSource, {
        authorId: ids.writer,
        title: 'Deleted one',
      });
      await ctx.dataSource.query(
        'UPDATE articles SET deleted_at = now() WHERE id = $1',
        [gone],
      );
      await feedback(gone, { body: 'Hello?' }, 'editor').expect(404);
    });
  });

  // ------------------------------------------------------------ moderation

  describe('moderation', () => {
    let target: CommentBody;

    beforeAll(async () => {
      target = (
        await post(published2, { body: 'Something rude.' }, 'reader2').expect(
          201,
        )
      ).body as CommentBody;
    });

    it('readers and writers get 403', async () => {
      for (const who of ['reader', 'writer']) {
        await ctx
          .http()
          .patch(`${API}/comments/${target.id}/moderate`)
          .set(auth(who))
          .send({ state: 'HIDDEN' })
          .expect(403);
        await ctx
          .http()
          .get(`${API}/moderation/comments`)
          .set(auth(who))
          .expect(403);
      }
    });

    it('hides a comment: count drops, body is withheld publicly, action logged', async () => {
      const before = (await counts(published2)).comment_count;
      const res = await ctx
        .http()
        .patch(`${API}/comments/${target.id}/moderate`)
        .set(auth('editor'))
        .send({ state: 'HIDDEN' })
        .expect(200);
      const item = res.body as ModerationItem;
      expect(item.state).toBe('HIDDEN');
      expect(item.body).toBe('Something rude.');
      expect(item.moderatedBy).toEqual({ id: ids.editor, name: 'Test editor' });
      expect(item.moderatedAt).toEqual(expect.any(String));
      expect((await counts(published2)).comment_count).toBe(before - 1);

      const shown = (await list(published2)).data.find(
        (c) => c.id === target.id,
      );
      expect(shown).toEqual(
        expect.objectContaining({ body: null, state: 'HIDDEN' }),
      );

      const logs: { action: string }[] = await ctx.dataSource.query(
        `SELECT action FROM activity_logs WHERE entity_type = 'COMMENT' AND entity_id = $1`,
        [target.id],
      );
      expect(logs.map((l) => l.action)).toEqual(['COMMENT_HIDDEN']);

      // Hiding again changes nothing.
      await ctx
        .http()
        .patch(`${API}/comments/${target.id}/moderate`)
        .set(auth('editor'))
        .send({ state: 'HIDDEN' })
        .expect(200);
      expect((await counts(published2)).comment_count).toBe(before - 1);
      await expectCountConsistent(published2);
    });

    it('replies to a hidden comment are refused', async () => {
      await post(published2, { body: 'Reply', parentId: target.id }).expect(
        400,
      );
    });

    it('lists comments for moderators with their article, filterable by state', async () => {
      const res = await ctx
        .http()
        .get(`${API}/moderation/comments?state=HIDDEN`)
        .set(auth('admin'))
        .expect(200);
      const page = res.body as Page<ModerationItem>;
      expect(page.data.map((c) => c.id)).toEqual([target.id]);
      expect(page.data[0].article).toEqual({
        id: published2,
        title: 'Another published piece',
        slug: 'another-published-piece',
      });
      const all = (
        await ctx
          .http()
          .get(`${API}/moderation/comments`)
          .set(auth('editor'))
          .expect(200)
      ).body as Page<ModerationItem>;
      expect(all.data.length).toBeGreaterThan(1);
      expect(all.data.every((c) => c.state !== 'DELETED')).toBe(true);
      await ctx
        .http()
        .get(`${API}/moderation/comments?state=GONE`)
        .set(auth('editor'))
        .expect(400);
    });

    it('restores a comment: count back up, COMMENT_RESTORED logged', async () => {
      const before = (await counts(published2)).comment_count;
      await ctx
        .http()
        .patch(`${API}/comments/${target.id}/moderate`)
        .set(auth('admin'))
        .send({ state: 'VISIBLE' })
        .expect(200);
      expect((await counts(published2)).comment_count).toBe(before + 1);
      const logs: { action: string }[] = await ctx.dataSource.query(
        `SELECT action FROM activity_logs WHERE entity_type = 'COMMENT' AND entity_id = $1
          ORDER BY id`,
        [target.id],
      );
      expect(logs.map((l) => l.action)).toEqual([
        'COMMENT_HIDDEN',
        'COMMENT_RESTORED',
      ]);
      await expectCountConsistent(published2);
    });

    it('rejects bad states, feedback comments and missing comments', async () => {
      await ctx
        .http()
        .patch(`${API}/comments/${target.id}/moderate`)
        .set(auth('editor'))
        .send({ state: 'DELETED' })
        .expect(400);
      const thread = (
        await ctx
          .http()
          .get(`${API}/articles/${inReview}/feedback`)
          .set(auth('editor'))
          .expect(200)
      ).body as CommentBody[];
      await ctx
        .http()
        .patch(`${API}/comments/${thread[0].id}/moderate`)
        .set(auth('editor'))
        .send({ state: 'HIDDEN' })
        .expect(409);
      await ctx
        .http()
        .patch(`${API}/comments/${MISSING}/moderate`)
        .set(auth('editor'))
        .send({ state: 'HIDDEN' })
        .expect(404);
    });
  });

  // ------------------------------------------------------------ delete

  describe('DELETE /comments/:id', () => {
    it('owner deletes their comment; others get 403; count stays in sync', async () => {
      const mine = (
        await post(published2, { body: 'Mine to delete.' }, 'reader').expect(
          201,
        )
      ).body as CommentBody;
      const before = (await counts(published2)).comment_count;

      await ctx
        .http()
        .delete(`${API}/comments/${mine.id}`)
        .set(auth('reader2'))
        .expect(403);
      await ctx
        .http()
        .delete(`${API}/comments/${mine.id}`)
        .set(auth('writer2')) // the article's author is not a moderator
        .expect(403);
      await ctx
        .http()
        .delete(`${API}/comments/${mine.id}`)
        .set(auth('reader'))
        .expect(204);
      expect((await counts(published2)).comment_count).toBe(before - 1);
      await ctx
        .http()
        .delete(`${API}/comments/${mine.id}`)
        .set(auth('reader'))
        .expect(404);
      expect(
        (await list(published2, '?limit=50')).data.some(
          (c) => c.id === mine.id,
        ),
      ).toBe(false);
      await expectCountConsistent(published2);
    });

    it('a deleted comment with replies shows as removed; replies stay', async () => {
      const top = (
        await post(published2, { body: 'Will be deleted.' }, 'reader').expect(
          201,
        )
      ).body as CommentBody;
      await post(
        published2,
        { body: 'Still here.', parentId: top.id },
        'reader2',
      ).expect(201);
      await ctx
        .http()
        .delete(`${API}/comments/${top.id}`)
        .set(auth('reader'))
        .expect(204);
      const shown = (await list(published2, '?limit=50')).data.find(
        (c) => c.id === top.id,
      );
      expect(shown).toEqual(
        expect.objectContaining({ body: null, state: 'DELETED' }),
      );
      expect(shown?.replies.map((r) => r.body)).toEqual(['Still here.']);
      await expectCountConsistent(published2);
    });

    it('editors delete any comment; deleting a hidden comment leaves the count alone', async () => {
      const c = (
        await post(published2, { body: 'Hide then delete.' }, 'reader2').expect(
          201,
        )
      ).body as CommentBody;
      await ctx
        .http()
        .patch(`${API}/comments/${c.id}/moderate`)
        .set(auth('editor'))
        .send({ state: 'HIDDEN' })
        .expect(200);
      const before = (await counts(published2)).comment_count;
      await ctx
        .http()
        .delete(`${API}/comments/${c.id}`)
        .set(auth('editor2'))
        .expect(204);
      expect((await counts(published2)).comment_count).toBe(before);
      await expectCountConsistent(published2);
    });

    it('feedback comments are 404 for users outside the thread', async () => {
      const f = (
        await feedback(inReview, { body: 'Private note.' }, 'editor').expect(
          201,
        )
      ).body as CommentBody;
      await ctx
        .http()
        .delete(`${API}/comments/${f.id}`)
        .set(auth('reader'))
        .expect(404);
      await ctx
        .http()
        .delete(`${API}/comments/${f.id}`)
        .set(auth('writer')) // the author can see it but it is not theirs
        .expect(403);
      await ctx
        .http()
        .delete(`${API}/comments/${f.id}`)
        .set(auth('editor'))
        .expect(204);
    });
  });

  // ------------------------------------------------------------ rate limit

  it('rate-limits comment creation per user (429)', async () => {
    const previous = process.env.THROTTLE_COMMENT_LIMIT;
    process.env.THROTTLE_COMMENT_LIMIT = '2';
    try {
      await post(published, { body: 'one' }, 'spammer').expect(201);
      await post(published, { body: 'two' }, 'spammer').expect(201);
      const res = await post(published, { body: 'three' }, 'spammer').expect(
        429,
      );
      expectErrorShape(res.body, 429, 'TOO_MANY_REQUESTS');
      // Another user on the same IP is not affected.
      await post(published, { body: 'fine' }, 'editor2').expect(201);
    } finally {
      process.env.THROTTLE_COMMENT_LIMIT = previous;
    }
    await expectCountConsistent(published);
  });

  // ------------------------------------------------------------ likes

  describe('likes', () => {
    const like = (id: string, who = 'reader') =>
      ctx.http().post(`${API}/articles/${id}/like`).set(auth(who));
    const unlike = (id: string, who = 'reader') =>
      ctx.http().delete(`${API}/articles/${id}/like`).set(auth(who));
    const bySlug = (token?: string) => {
      const req = ctx.http().get(`${API}/articles/slug/open-for-comments`);
      if (token) req.set('Authorization', `Bearer ${token}`);
      return req.expect(200);
    };

    it('is idempotent and keeps like_count in sync', async () => {
      await like(published).expect(204);
      await like(published).expect(204);
      expect((await counts(published)).like_count).toBe(1);
      await like(published, 'reader2').expect(204);
      expect((await counts(published)).like_count).toBe(2);
      await unlike(published).expect(204);
      await unlike(published).expect(204);
      expect((await counts(published)).like_count).toBe(1);
      const rows: { n: number }[] = await ctx.dataSource.query(
        'SELECT count(*)::int AS n FROM article_likes WHERE article_id = $1',
        [published],
      );
      expect(rows[0].n).toBe(1);
    });

    it('concurrent likes by the same user count once', async () => {
      await Promise.all(
        Array.from({ length: 5 }, () => like(published2, 'writer').expect(204)),
      );
      expect((await counts(published2)).like_count).toBe(1);
    });

    it('only published articles; 401 when not logged in', async () => {
      await like(draft).expect(404);
      await like(MISSING).expect(404);
      await unlike(inReview).expect(404);
      await ctx.http().post(`${API}/articles/${published}/like`).expect(401);
    });

    it('GET /articles/slug/:slug reports likedByMe for the caller', async () => {
      const anon = (await bySlug()).body as { likedByMe: boolean };
      expect(anon.likedByMe).toBe(false);
      const liker = (await bySlug(sessions.reader2.accessToken)).body as {
        likedByMe: boolean;
        likeCount: number;
      };
      expect(liker.likedByMe).toBe(true);
      expect(liker.likeCount).toBe(1);
      const other = (await bySlug(sessions.reader.accessToken)).body as {
        likedByMe: boolean;
      };
      expect(other.likedByMe).toBe(false);
      // A bad token on this public route is ignored, not a 401.
      const bad = (await bySlug('not.a.token')).body as { likedByMe: boolean };
      expect(bad.likedByMe).toBe(false);
    });
  });
});
