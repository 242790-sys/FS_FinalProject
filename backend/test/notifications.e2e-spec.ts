import { Role } from '../src/common/enums/role.enum';
import {
  API,
  createTestApp,
  expectErrorShape,
  insertCategory,
  insertUser,
  login,
  LoginResult,
  TestContext,
} from './utils/test-app';

interface ArticleBody {
  id: string;
  title: string;
  slug: string | null;
  status: string;
}

interface NotificationBody {
  id: string;
  type: string;
  title: string;
  link: string | null;
  articleId: string | null;
  readAt: string | null;
  createdAt: string;
}

interface Page<T> {
  data: T[];
  meta: { page: number; limit: number; total: number; totalPages: number };
}

const LONG_BODY = `<p>${'Sonder '.repeat(210).trim()}</p>`;
const MISSING = '00000000-0000-4000-8000-000000000000';

/**
 * FR-09 with the real NotificationsPort (NotificationsService): every workflow action
 * creates the right notifications in the same transaction, and the bell endpoints.
 */
describe('Notifications (e2e)', () => {
  let ctx: TestContext;
  const ids: Record<string, string> = {};
  const sessions: Record<string, LoginResult> = {};
  let categoryId: string;

  beforeAll(async () => {
    ctx = await createTestApp();
    for (const [key, role] of [
      ['admin', Role.ADMIN],
      ['editor', Role.EDITOR],
      ['editor2', Role.EDITOR],
      ['writer', Role.WRITER],
      ['writer2', Role.WRITER],
      ['reader', Role.READER],
    ] as const) {
      ids[key] = await insertUser(ctx.dataSource, {
        email: `${key}@sonder.test`,
        role,
        name: `Test ${key}`,
      });
      sessions[key] = await login(ctx, `${key}@sonder.test`);
    }
    ids.inactiveEditor = await insertUser(ctx.dataSource, {
      email: 'gone-editor@sonder.test',
      role: Role.EDITOR,
      isActive: false,
    });
    categoryId = await insertCategory(ctx.dataSource, {
      name: 'Technology',
      slug: 'tech',
    });
  });

  afterAll(async () => {
    await ctx?.app.close();
  });

  const auth = (key: string) => ({
    Authorization: `Bearer ${sessions[key].accessToken}`,
  });

  const createReady = async (who = 'writer', title = 'A complete article') =>
    (
      await ctx
        .http()
        .post(`${API}/articles`)
        .set(auth(who))
        .send({ title, bodyHtml: LONG_BODY, categoryId, tags: ['testing'] })
        .expect(201)
    ).body as ArticleBody;

  const submit = (id: string, who = 'writer') =>
    ctx.http().post(`${API}/articles/${id}/submit`).set(auth(who)).send();

  const review = (id: string, body: Record<string, unknown>, who = 'editor') =>
    ctx.http().post(`${API}/articles/${id}/review`).set(auth(who)).send(body);

  const publish = (id: string, who = 'editor') =>
    ctx.http().post(`${API}/articles/${id}/publish`).set(auth(who)).send();

  type Row = {
    recipient_id: string;
    type: string;
    link: string;
    title: string;
  };
  const rowsFor = async (articleId: string): Promise<Row[]> =>
    ctx.dataSource.query(
      `SELECT recipient_id, type, link, title FROM notifications
        WHERE article_id = $1 ORDER BY created_at, id`,
      [articleId],
    );
  const recipientsOf = (rows: Row[], type: string) =>
    rows
      .filter((r) => r.type === type)
      .map((r) => r.recipient_id)
      .sort();

  // ------------------------------------------------------- workflow actions

  describe('created by workflow actions', () => {
    it('submit → every active editor (not admins, not the author, not inactive)', async () => {
      const a = await createReady('writer', 'Notify on submit');
      await submit(a.id).expect(200);
      const rows = await rowsFor(a.id);
      expect(recipientsOf(rows, 'NEW_SUBMISSION')).toEqual(
        [ids.editor, ids.editor2].sort(),
      );
      expect(rows).toHaveLength(2);
      expect(rows[0]).toEqual(
        expect.objectContaining({
          title: 'New submission: Notify on submit',
          link: `/editor/review/${a.id}`,
        }),
      );
    });

    it('review start, every decision and publish notify the author only', async () => {
      const a = await createReady('writer', 'Full journey');
      await submit(a.id).expect(200);
      await ctx
        .http()
        .post(`${API}/articles/${a.id}/review/start`)
        .set(auth('editor'))
        .expect(200);
      await review(a.id, {
        decision: 'CHANGES_REQUESTED',
        feedback: 'Tighten it.',
      }).expect(200);
      await ctx
        .http()
        .patch(`${API}/articles/${a.id}`)
        .set(auth('writer'))
        .send({ title: 'Full journey, tightened' })
        .expect(200);
      await submit(a.id).expect(200);
      await review(a.id, { decision: 'APPROVED' }, 'editor2').expect(200);
      const live = (await publish(a.id).expect(200)).body as ArticleBody;

      const rows = await rowsFor(a.id);
      const forAuthor = rows.filter((r) => r.recipient_id === ids.writer);
      expect(forAuthor.map((r) => r.type)).toEqual([
        'REVIEW_STARTED',
        'CHANGES_REQUESTED',
        'APPROVED',
        'PUBLISHED',
      ]);
      expect(forAuthor.at(-1)).toEqual(
        expect.objectContaining({
          link: `/article/${live.slug}`,
          title: 'Published: Full journey, tightened',
        }),
      );
      expect(forAuthor[1].link).toBe(`/write/${a.id}`);
      // Two submissions → editors notified twice each; the acting editors get nothing else.
      expect(recipientsOf(rows, 'NEW_SUBMISSION')).toEqual(
        [ids.editor, ids.editor, ids.editor2, ids.editor2].sort(),
      );
      expect(rows.filter((r) => r.recipient_id === ids.admin)).toEqual([]);
    });

    it('reject notifies the author', async () => {
      const a = await createReady('writer2', 'Will be rejected');
      await submit(a.id, 'writer2').expect(200);
      await review(a.id, {
        decision: 'REJECTED',
        feedback: 'Off topic.',
      }).expect(200);
      const rows = await rowsFor(a.id);
      expect(recipientsOf(rows, 'REJECTED')).toEqual([ids.writer2]);
      expect(rows.find((r) => r.type === 'REJECTED')?.title).toBe(
        'Not accepted: Will be rejected',
      );
    });

    it('approve & publish in one call notifies APPROVED and PUBLISHED', async () => {
      const a = await createReady('writer2', 'Fast track');
      await submit(a.id, 'writer2').expect(200);
      await review(a.id, { decision: 'APPROVED', publish: true }).expect(200);
      const types = (await rowsFor(a.id))
        .filter((r) => r.recipient_id === ids.writer2)
        .map((r) => r.type)
        .sort(); // same transaction → same created_at
      expect(types).toEqual(['APPROVED', 'PUBLISHED']);
    });

    it('never notifies the actor (an admin publishing their own article)', async () => {
      const a = await createReady('admin', 'Admin wrote this');
      await submit(a.id, 'admin').expect(200);
      await review(a.id, { decision: 'APPROVED' }).expect(200);
      await publish(a.id, 'admin').expect(200);
      const forAdmin = (await rowsFor(a.id)).filter(
        (r) => r.recipient_id === ids.admin,
      );
      expect(forAdmin.map((r) => r.type)).toEqual(['APPROVED']);
    });
  });

  // -------------------------------------------------------- transactions

  describe('rollback when the notification insert fails', () => {
    /** A CHECK added NOT VALID only affects new rows; dropped again afterwards. */
    const failInsertsOf = async (type: string, fn: () => Promise<void>) => {
      await ctx.dataSource.query(
        `ALTER TABLE notifications ADD CONSTRAINT e2e_fail_type CHECK (type <> '${type}') NOT VALID`,
      );
      try {
        await fn();
      } finally {
        await ctx.dataSource.query(
          'ALTER TABLE notifications DROP CONSTRAINT IF EXISTS e2e_fail_type',
        );
      }
    };

    const state = async (id: string) => {
      const [article]: { status: string; current_version: number }[] =
        await ctx.dataSource.query(
          'SELECT status, current_version FROM articles WHERE id = $1',
          [id],
        );
      const [counts]: { versions: number; reviews: number; logs: number }[] =
        await ctx.dataSource.query(
          `SELECT
             (SELECT count(*)::int FROM article_versions WHERE article_id = $1) AS versions,
             (SELECT count(*)::int FROM article_reviews WHERE article_id = $1) AS reviews,
             (SELECT count(*)::int FROM activity_logs WHERE entity_id = $1) AS logs`,
          [id],
        );
      const notes = await rowsFor(id);
      return { ...article, ...counts, notes: notes.length };
    };

    it('submit: nothing persists (status, version, log, notifications)', async () => {
      const a = await createReady('writer', 'Submit rollback');
      const before = await state(a.id);
      await failInsertsOf('NEW_SUBMISSION', async () => {
        const res = await submit(a.id).expect(500);
        expectErrorShape(res.body, 500, 'INTERNAL_ERROR');
      });
      expect(await state(a.id)).toEqual(before);
      expect(before.status).toBe('DRAFT');
      await submit(a.id).expect(200);
    });

    it('decision: status, review row and log roll back together', async () => {
      const a = await createReady('writer', 'Decision rollback');
      await submit(a.id).expect(200);
      const before = await state(a.id);
      await failInsertsOf('APPROVED', async () => {
        await review(a.id, { decision: 'APPROVED' }).expect(500);
      });
      expect(await state(a.id)).toEqual(before);
      expect(before.status).toBe('UNDER_REVIEW');
    });

    it('publish: status, slug and version roll back together', async () => {
      const a = await createReady('writer', 'Publish rollback');
      await submit(a.id).expect(200);
      await review(a.id, { decision: 'APPROVED' }).expect(200);
      const before = await state(a.id);
      await failInsertsOf('PUBLISHED', async () => {
        await publish(a.id).expect(500);
      });
      expect(await state(a.id)).toEqual(before);
      const [row]: { slug: string | null }[] = await ctx.dataSource.query(
        'SELECT slug FROM articles WHERE id = $1',
        [a.id],
      );
      expect(row.slug).toBeNull();
    });

    it('comment: the comment and comment_count roll back too', async () => {
      const a = await createReady('writer', 'Comment rollback');
      await submit(a.id).expect(200);
      await review(a.id, { decision: 'APPROVED', publish: true }).expect(200);
      await failInsertsOf('NEW_COMMENT', async () => {
        await ctx
          .http()
          .post(`${API}/articles/${a.id}/comments`)
          .set(auth('reader'))
          .send({ body: 'Will not stick.' })
          .expect(500);
      });
      const [row]: { comment_count: number; n: number }[] =
        await ctx.dataSource.query(
          `SELECT comment_count, (SELECT count(*)::int FROM comments WHERE article_id = $1) AS n
             FROM articles WHERE id = $1`,
          [a.id],
        );
      expect(row).toEqual({ comment_count: 0, n: 0 });
    });
  });

  // -------------------------------------------------------- bell endpoints

  describe('bell endpoints', () => {
    const get = (who: string, query = '') =>
      ctx.http().get(`${API}/notifications${query}`).set(auth(who));
    const unread = async (who: string) =>
      (
        (await get(who, '/unread-count').expect(200)).body as {
          count: number;
        }
      ).count;

    it('401 without a token', async () => {
      await ctx.http().get(`${API}/notifications`).expect(401);
      await ctx.http().get(`${API}/notifications/unread-count`).expect(401);
      await ctx.http().patch(`${API}/notifications/read-all`).expect(401);
    });

    it('lists own notifications newest first with the documented shape', async () => {
      const page = (await get('writer', '?limit=50').expect(200))
        .body as Page<NotificationBody>;
      expect(page.data.length).toBeGreaterThan(0);
      expect(Object.keys(page.data[0]).sort()).toEqual(
        [
          'articleId',
          'createdAt',
          'id',
          'link',
          'readAt',
          'title',
          'type',
        ].sort(),
      );
      const times = page.data.map((n) => Date.parse(n.createdAt));
      expect([...times].sort((x, y) => y - x)).toEqual(times);
      const [own]: { n: number }[] = await ctx.dataSource.query(
        'SELECT count(*)::int AS n FROM notifications WHERE recipient_id = $1',
        [ids.writer],
      );
      expect(page.meta.total).toBe(own.n);
      expect((await get('reader').expect(200)).body).toEqual(
        expect.objectContaining({ data: [] }),
      );
      await get('writer', '?unread=maybe').expect(400);
    });

    it('unread count, mark one read (own only), unread filter, read-all', async () => {
      const total = await unread('writer');
      expect(total).toBeGreaterThan(1);
      const list = (await get('writer', '?unread=true&limit=50').expect(200))
        .body as Page<NotificationBody>;
      expect(list.meta.total).toBe(total);
      expect(list.data.every((n) => n.readAt === null)).toBe(true);
      const target = list.data[0];

      // Someone else's notification is a 404, and stays unread.
      await ctx
        .http()
        .patch(`${API}/notifications/${target.id}/read`)
        .set(auth('writer2'))
        .expect(404);
      await ctx
        .http()
        .patch(`${API}/notifications/${MISSING}/read`)
        .set(auth('writer'))
        .expect(404);
      await ctx
        .http()
        .patch(`${API}/notifications/not-an-id/read`)
        .set(auth('writer'))
        .expect(404);
      expect(await unread('writer')).toBe(total);

      const res = await ctx
        .http()
        .patch(`${API}/notifications/${target.id}/read`)
        .set(auth('writer'))
        .expect(200);
      const read = res.body as NotificationBody;
      expect(read.id).toBe(target.id);
      expect(read.readAt).toEqual(expect.any(String));
      expect(await unread('writer')).toBe(total - 1);

      // Marking again keeps the first read time.
      const again = (
        await ctx
          .http()
          .patch(`${API}/notifications/${target.id}/read`)
          .set(auth('writer'))
          .expect(200)
      ).body as NotificationBody;
      expect(again.readAt).toBe(read.readAt);

      const otherBefore = await unread('editor');
      const all = await ctx
        .http()
        .patch(`${API}/notifications/read-all`)
        .set(auth('writer'))
        .expect(200);
      expect(all.body).toEqual({ updated: total - 1 });
      expect(await unread('writer')).toBe(0);
      expect(await unread('editor')).toBe(otherBefore);
      const left = (await get('writer', '?unread=true').expect(200))
        .body as Page<NotificationBody>;
      expect(left.data).toEqual([]);
    });
  });
});
