import { ArticleStatus } from '../src/common/enums/article-status.enum';
import { Role } from '../src/common/enums/role.enum';
import {
  NotificationsPort,
  NotifyInput,
} from '../src/modules/workflow/ports/notifications.port';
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

interface ArticleBody {
  id: string;
  title: string;
  slug: string | null;
  status: string;
  submittedAt: string | null;
  approvedAt: string | null;
  publishedAt: string | null;
}

interface ErrorBody {
  error: string;
  message: string;
  details?: { field: string; message: string }[];
}

interface QueueItem extends ArticleBody {
  author: { id: string };
  reviewingBy: { id: string; name: string } | null;
}

interface ReviewBody {
  decision: string;
  feedback: string | null;
  reviewer: { id: string; name: string };
  versionNumber: number;
  createdAt: string;
}

const LONG_BODY = `<p>${'Sonder '.repeat(210).trim()}</p>`;
const MISSING = '00000000-0000-4000-8000-000000000000';

/**
 * docs/05-editorial-workflow.md §3: every rule in the table has a test here, plus the full
 * happy path, the approve & publish shortcut and the queues.
 */
describe('Editorial workflow (e2e)', () => {
  let ctx: TestContext;
  const ids: Record<string, string> = {};
  const sessions: Record<string, LoginResult> = {};
  let categoryId: string;
  const notify = jest.fn<Promise<void>, [unknown, NotifyInput]>();

  beforeAll(async () => {
    notify.mockResolvedValue(undefined);
    ctx = await createTestApp({}, (b) =>
      b.overrideProvider(NotificationsPort).useValue({ notify }),
    );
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
    categoryId = await insertCategory(ctx.dataSource, {
      name: 'Technology',
      slug: 'tech',
    });
  });

  afterAll(async () => {
    await ctx?.app.close();
  });

  beforeEach(() => {
    notify.mockClear();
    notify.mockResolvedValue(undefined);
  });

  const auth = (key: string) => ({
    Authorization: `Bearer ${sessions[key].accessToken}`,
  });

  /** A complete draft created through the API. */
  const createReady = async (
    who = 'writer',
    title = 'A complete article',
  ): Promise<ArticleBody> => {
    const res = await ctx
      .http()
      .post(`${API}/articles`)
      .set(auth(who))
      .send({ title, bodyHtml: LONG_BODY, categoryId, tags: ['testing'] })
      .expect(201);
    return res.body as ArticleBody;
  };

  const submit = (id: string, who = 'writer') =>
    ctx.http().post(`${API}/articles/${id}/submit`).set(auth(who)).send();

  const review = (id: string, body: Record<string, unknown>, who = 'editor') =>
    ctx.http().post(`${API}/articles/${id}/review`).set(auth(who)).send(body);

  const publish = (id: string, who = 'editor') =>
    ctx.http().post(`${API}/articles/${id}/publish`).set(auth(who)).send();

  const inReview = async (who = 'writer', title?: string) => {
    const a = await createReady(who, title);
    await submit(a.id, who).expect(200);
    return a.id;
  };

  /** Fixture in any status (bypasses the workflow). */
  const fixture = (status: ArticleStatus, authorKey = 'writer') =>
    insertArticle(ctx.dataSource, {
      authorId: ids[authorKey],
      title: `Fixture ${status} ${Math.random().toString(36).slice(2, 8)}`,
      status,
      categoryId,
      slug:
        status === ArticleStatus.PUBLISHED
          ? `fixture-${Math.random().toString(36).slice(2, 10)}`
          : null,
      bodyText: 'Fixture body.',
    });

  const statusOf = async (id: string): Promise<string> => {
    const rows: { status: string }[] = await ctx.dataSource.query(
      'SELECT status FROM articles WHERE id = $1',
      [id],
    );
    return rows[0].status;
  };

  const countRows = async (sql: string, params: unknown[]) => {
    const rows: { n: number }[] = await ctx.dataSource.query(sql, params);
    return rows[0].n;
  };

  // ------------------------------------------------------- §3 rule table

  describe('rules from docs/05 §3', () => {
    it('a writer cannot set status (PATCH with status → 400)', async () => {
      const a = await createReady();
      const res = await ctx
        .http()
        .patch(`${API}/articles/${a.id}`)
        .set(auth('writer'))
        .send({ status: 'APPROVED' });
      expect(res.status).toBe(400);
      expectErrorShape(res.body, 400, 'VALIDATION_ERROR');
      expect(await statusOf(a.id)).toBe('DRAFT');
    });

    it('a writer calling /review → 403', async () => {
      const id = await inReview('writer2');
      const res = await review(id, { decision: 'APPROVED' }, 'writer');
      expect(res.status).toBe(403);
      expectErrorShape(res.body, 403, 'FORBIDDEN');
    });

    it('a reader calling /publish → 403', async () => {
      const id = await fixture(ArticleStatus.APPROVED);
      const res = await publish(id, 'reader');
      expect(res.status).toBe(403);
      expectErrorShape(res.body, 403, 'FORBIDDEN');
    });

    it.each([
      ArticleStatus.DRAFT,
      ArticleStatus.CHANGES_REQUESTED,
      ArticleStatus.APPROVED,
      ArticleStatus.PUBLISHED,
      ArticleStatus.REJECTED,
    ])('approving a %s article → 409 INVALID_TRANSITION', async (status) => {
      const id = await fixture(status);
      const res = await review(id, { decision: 'APPROVED' });
      expect(res.status).toBe(409);
      expectErrorShape(res.body, 409, 'INVALID_TRANSITION');
      expect(await statusOf(id)).toBe(status);
    });

    it('the 409 message names the current status', async () => {
      const id = await fixture(ArticleStatus.DRAFT);
      const res = await review(id, { decision: 'APPROVED' });
      expect((res.body as ErrorBody).message).toBe(
        'This article is a draft. Submit it for review before approving.',
      );
    });

    it.each([
      ArticleStatus.DRAFT,
      ArticleStatus.UNDER_REVIEW,
      ArticleStatus.CHANGES_REQUESTED,
      ArticleStatus.PUBLISHED,
      ArticleStatus.REJECTED,
    ])('publishing a %s article → 409 INVALID_TRANSITION', async (status) => {
      const id = await fixture(status);
      const res = await publish(id);
      expect(res.status).toBe(409);
      expectErrorShape(res.body, 409, 'INVALID_TRANSITION');
      expect(await statusOf(id)).toBe(status);
    });

    it('an editor reviewing their own article → 403 CANNOT_REVIEW_OWN_ARTICLE', async () => {
      const id = await fixture(ArticleStatus.UNDER_REVIEW, 'editor');
      for (const body of [
        { decision: 'APPROVED' },
        { decision: 'REJECTED', feedback: 'No.' },
      ]) {
        const res = await review(id, body);
        expect(res.status).toBe(403);
        expectErrorShape(res.body, 403, 'CANNOT_REVIEW_OWN_ARTICLE');
      }
      const start = await ctx
        .http()
        .post(`${API}/articles/${id}/review/start`)
        .set(auth('editor'));
      expect(start.status).toBe(403);
      expectErrorShape(start.body, 403, 'CANNOT_REVIEW_OWN_ARTICLE');
      expect(await statusOf(id)).toBe('UNDER_REVIEW');
    });

    it("a writer editing or submitting another writer's article → 404", async () => {
      const a = await createReady('writer');
      const edit = await ctx
        .http()
        .patch(`${API}/articles/${a.id}`)
        .set(auth('writer2'))
        .send({ title: 'Mine now' });
      expect(edit.status).toBe(404);
      expectErrorShape(edit.body, 404, 'NOT_FOUND');
      const sub = await submit(a.id, 'writer2');
      expect(sub.status).toBe(404);
      expectErrorShape(sub.body, 404, 'NOT_FOUND');
    });

    it.each([
      ArticleStatus.UNDER_REVIEW,
      ArticleStatus.APPROVED,
      ArticleStatus.PUBLISHED,
      ArticleStatus.REJECTED,
    ])('a writer editing a %s article → 409 ARTICLE_LOCKED', async (status) => {
      const id = await fixture(status);
      const res = await ctx
        .http()
        .patch(`${API}/articles/${id}`)
        .set(auth('writer'))
        .send({ title: 'Edited' });
      expect(res.status).toBe(409);
      expectErrorShape(res.body, 409, 'ARTICLE_LOCKED');
    });

    it.each(['CHANGES_REQUESTED', 'REJECTED'])(
      '%s without feedback → 400 FEEDBACK_REQUIRED',
      async (decision) => {
        const id = await inReview();
        for (const body of [
          { decision },
          { decision, feedback: '' },
          { decision, feedback: '   ' },
          { decision, feedback: null },
        ]) {
          const res = await review(id, body);
          expect(res.status).toBe(400);
          expectErrorShape(res.body, 400, 'FEEDBACK_REQUIRED');
        }
        expect(await statusOf(id)).toBe('UNDER_REVIEW');
        expect(
          await countRows(
            'SELECT count(*)::int AS n FROM article_reviews WHERE article_id = $1',
            [id],
          ),
        ).toBe(0);
      },
    );

    it('submit with missing fields → 422 ARTICLE_INCOMPLETE with details', async () => {
      const res0 = await ctx
        .http()
        .post(`${API}/articles`)
        .set(auth('writer'))
        .send({ title: 'Too short', bodyHtml: '<p>Only a few words.</p>' })
        .expect(201);
      const id = (res0.body as ArticleBody).id;
      const res = await submit(id);
      expect(res.status).toBe(422);
      expectErrorShape(res.body, 422, 'ARTICLE_INCOMPLETE');
      const fields = ((res.body as ErrorBody).details ?? []).map(
        (d) => d.field,
      );
      expect(fields).toEqual(
        expect.arrayContaining(['bodyHtml', 'categoryId']),
      );
      expect(await statusOf(id)).toBe('DRAFT');
    });

    it('submit with more than 5 tags → 422 with a tags detail', async () => {
      const a = await createReady();
      for (let i = 0; i < 6; i++) {
        await ctx.dataSource.query(
          `WITH t AS (INSERT INTO tags (name, slug) VALUES ($1, $1) RETURNING id)
           INSERT INTO article_tags (article_id, tag_id) SELECT $2, id FROM t`,
          [`extra-tag-${i}-${a.id.slice(0, 6)}`, a.id],
        );
      }
      const res = await submit(a.id);
      expect(res.status).toBe(422);
      expect(
        ((res.body as ErrorBody).details ?? []).map((d) => d.field),
      ).toContain('tags');
    });

    it('two editors deciding concurrently → one 200, one 409', async () => {
      const id = await inReview();
      const [r1, r2] = await Promise.all([
        review(id, { decision: 'APPROVED' }, 'editor'),
        review(
          id,
          { decision: 'REJECTED', feedback: 'Not for us.' },
          'editor2',
        ),
      ]);
      expect([r1.status, r2.status].sort()).toEqual([200, 409]);
      const loser = r1.status === 409 ? r1 : r2;
      expectErrorShape(loser.body, 409, 'INVALID_TRANSITION');
      expect(
        await countRows(
          'SELECT count(*)::int AS n FROM article_reviews WHERE article_id = $1',
          [id],
        ),
      ).toBe(1);
    });

    it('two concurrent publishes → one 200, one 409', async () => {
      const id = await inReview();
      await review(id, { decision: 'APPROVED' }).expect(200);
      const [p1, p2] = await Promise.all([
        publish(id, 'editor'),
        publish(id, 'editor2'),
      ]);
      expect([p1.status, p2.status].sort()).toEqual([200, 409]);
    });

    it('a failure mid-transaction (notification throws) persists nothing', async () => {
      const id = await inReview();
      const logsBefore = await countRows(
        'SELECT count(*)::int AS n FROM activity_logs WHERE entity_id = $1',
        [id],
      );
      notify.mockRejectedValueOnce(new Error('notification insert failed'));
      const res = await review(id, { decision: 'APPROVED' });
      expect(res.status).toBe(500);
      expectErrorShape(res.body, 500, 'INTERNAL_ERROR');

      const rows: { status: string; approved_at: Date | null }[] =
        await ctx.dataSource.query(
          'SELECT status, approved_at FROM articles WHERE id = $1',
          [id],
        );
      expect(rows[0]).toEqual({ status: 'UNDER_REVIEW', approved_at: null });
      expect(
        await countRows(
          'SELECT count(*)::int AS n FROM article_reviews WHERE article_id = $1',
          [id],
        ),
      ).toBe(0);
      expect(
        await countRows(
          'SELECT count(*)::int AS n FROM activity_logs WHERE entity_id = $1',
          [id],
        ),
      ).toBe(logsBefore);
    });

    it('a failed submit side effect leaves the draft untouched', async () => {
      const a = await createReady();
      notify.mockRejectedValueOnce(new Error('boom'));
      const res = await submit(a.id);
      expect(res.status).toBe(500);
      const rows: { status: string; submitted_at: Date | null }[] =
        await ctx.dataSource.query(
          'SELECT status, submitted_at FROM articles WHERE id = $1',
          [a.id],
        );
      expect(rows[0]).toEqual({ status: 'DRAFT', submitted_at: null });
    });
  });

  // ------------------------------------------------------------ happy paths

  describe('happy paths', () => {
    it('DRAFT → UNDER_REVIEW → CHANGES_REQUESTED → DRAFT → UNDER_REVIEW → APPROVED → PUBLISHED', async () => {
      const a = await createReady('writer', 'The whole journey');

      // Submit (T2)
      const s1 = await submit(a.id).expect(200);
      expect(s1.body).toEqual(
        expect.objectContaining({
          status: 'UNDER_REVIEW',
          submittedAt: expect.any(String),
        }),
      );
      expect(notify).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          type: 'NEW_SUBMISSION',
          role: Role.EDITOR,
          articleId: a.id,
        }),
      );

      // Editors can open it now; the queue shows it.
      await ctx
        .http()
        .get(`${API}/articles/${a.id}`)
        .set(auth('editor'))
        .expect(200);

      // Request changes (T4)
      notify.mockClear();
      const rc = await review(a.id, {
        decision: 'CHANGES_REQUESTED',
        feedback: 'Please add a source.',
      }).expect(200);
      expect((rc.body as ArticleBody).status).toBe('CHANGES_REQUESTED');
      expect(notify).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          type: 'CHANGES_REQUESTED',
          recipientIds: [ids.writer],
        }),
      );

      // Resubmitting without editing is not allowed.
      const early = await submit(a.id);
      expect(early.status).toBe(409);
      expectErrorShape(early.body, 409, 'INVALID_TRANSITION');

      // Author edit reopens to DRAFT (T6 through REOPEN_ON_EDIT)
      const edit = await ctx
        .http()
        .patch(`${API}/articles/${a.id}`)
        .set(auth('writer'))
        .send({ excerpt: 'Now with a source.' })
        .expect(200);
      expect((edit.body as ArticleBody).status).toBe('DRAFT');
      expect(
        await countRows(
          `SELECT count(*)::int AS n FROM activity_logs WHERE entity_id = $1 AND action = 'ARTICLE_REOPENED'`,
          [a.id],
        ),
      ).toBe(1);

      // Resubmit, approve (T3), publish (T7)
      await submit(a.id).expect(200);
      const ap = await review(a.id, { decision: 'APPROVED' }, 'editor2').expect(
        200,
      );
      expect(ap.body).toEqual(
        expect.objectContaining({
          status: 'APPROVED',
          approvedAt: expect.any(String),
        }),
      );

      const queue = await ctx
        .http()
        .get(`${API}/reviews/publish-queue`)
        .set(auth('editor'))
        .expect(200);
      const queued = (queue.body as { data: QueueItem[] }).data.find(
        (x) => x.id === a.id,
      ) as unknown as { approvedBy: { id: string } | null };
      expect(queued?.approvedBy?.id).toBe(ids.editor2);

      notify.mockClear();
      const pub = await publish(a.id).expect(200);
      expect(pub.body).toEqual(
        expect.objectContaining({
          status: 'PUBLISHED',
          slug: 'the-whole-journey',
          publishedAt: expect.any(String),
        }),
      );
      expect(notify).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          type: 'PUBLISHED',
          link: '/article/the-whole-journey',
        }),
      );
      const row: { published_by: string }[] = await ctx.dataSource.query(
        'SELECT published_by FROM articles WHERE id = $1',
        [a.id],
      );
      expect(row[0].published_by).toBe(ids.editor);

      // Readers can now find it by slug.
      await ctx
        .http()
        .get(`${API}/articles/slug/the-whole-journey`)
        .expect(200);

      // Review timeline (newest first)
      const hist = await ctx
        .http()
        .get(`${API}/articles/${a.id}/reviews`)
        .set(auth('writer'))
        .expect(200);
      const timeline = hist.body as ReviewBody[];
      expect(timeline.map((r) => r.decision)).toEqual([
        'APPROVED',
        'CHANGES_REQUESTED',
      ]);
      expect(timeline[0].versionNumber).toBe(4);
      expect(timeline[1]).toEqual(
        expect.objectContaining({
          feedback: 'Please add a source.',
          reviewer: { id: ids.editor, name: 'Test editor' },
          // v1 create, v2 SUBMIT (reviewed), v3 SAVE, v4 SUBMIT, v5 PUBLISH
          versionNumber: 2,
          createdAt: expect.any(String),
        }),
      );

      // Every transition was logged.
      const actions: { action: string }[] = await ctx.dataSource.query(
        `SELECT action FROM activity_logs WHERE entity_id = $1 ORDER BY id`,
        [a.id],
      );
      expect(actions.map((x) => x.action)).toEqual(
        expect.arrayContaining([
          'ARTICLE_SUBMITTED',
          'ARTICLE_CHANGES_REQUESTED',
          'ARTICLE_REOPENED',
          'ARTICLE_APPROVED',
          'ARTICLE_PUBLISHED',
        ]),
      );
    });

    it('approve & publish (T8) in one action records both steps', async () => {
      const id = await inReview('writer', 'Straight to print');
      const res = await review(id, {
        decision: 'APPROVED',
        publish: true,
      }).expect(200);
      expect(res.body).toEqual(
        expect.objectContaining({
          status: 'PUBLISHED',
          slug: 'straight-to-print',
          approvedAt: expect.any(String),
          publishedAt: expect.any(String),
        }),
      );
      const actions: { action: string }[] = await ctx.dataSource.query(
        `SELECT action FROM activity_logs WHERE entity_id = $1 ORDER BY id`,
        [id],
      );
      expect(actions.map((x) => x.action)).toEqual(
        expect.arrayContaining(['ARTICLE_APPROVED', 'ARTICLE_PUBLISHED']),
      );
      expect(notify.mock.calls.map((c) => c[1].type)).toEqual(
        expect.arrayContaining(['APPROVED', 'PUBLISHED']),
      );
    });

    it('publish:true with a non-approval decision → 400', async () => {
      const id = await inReview();
      const res = await review(id, {
        decision: 'REJECTED',
        feedback: 'No.',
        publish: true,
      });
      expect(res.status).toBe(400);
      expectErrorShape(res.body, 400, 'VALIDATION_ERROR');
      expect(await statusOf(id)).toBe('UNDER_REVIEW');
    });

    it('reject (T5) is final', async () => {
      const id = await inReview();
      await review(id, { decision: 'REJECTED', feedback: 'Off topic.' }).expect(
        200,
      );
      expect(await statusOf(id)).toBe('REJECTED');
      expect(notify.mock.calls.map((c) => c[1].type)).toContain('REJECTED');
      expect((await submit(id)).status).toBe(409);
    });

    it('publishing the same title twice gives unique slugs', async () => {
      const a = await inReview('writer', 'Same Title Twice');
      const b = await inReview('writer2', 'Same Title Twice');
      const ra = await review(a, {
        decision: 'APPROVED',
        publish: true,
      }).expect(200);
      const rb = await review(b, {
        decision: 'APPROVED',
        publish: true,
      }).expect(200);
      expect((ra.body as ArticleBody).slug).toBe('same-title-twice');
      expect((rb.body as ArticleBody).slug).toBe('same-title-twice-2');
    });

    it('admins can review and publish too', async () => {
      const id = await inReview();
      await review(id, { decision: 'APPROVED' }, 'admin').expect(200);
      await publish(id, 'admin').expect(200);
    });
  });

  // ------------------------------------------------------- queues and reads

  describe('queue, review start and history', () => {
    it('queue lists UNDER_REVIEW oldest first, excludes own, paginated', async () => {
      const own = await fixture(ArticleStatus.UNDER_REVIEW, 'editor');
      const first = await inReview('writer', 'Queue first');
      const second = await inReview('writer2', 'Queue second');

      const res = await ctx
        .http()
        .get(`${API}/reviews/queue?limit=50`)
        .set(auth('editor'))
        .expect(200);
      const body = res.body as {
        data: QueueItem[];
        meta: { page: number; limit: number; total: number };
      };
      const queueIds = body.data.map((x) => x.id);
      expect(queueIds).not.toContain(own);
      expect(queueIds.indexOf(first)).toBeLessThan(queueIds.indexOf(second));
      expect(body.data.every((x) => x.status === 'UNDER_REVIEW')).toBe(true);
      expect(body.meta).toEqual(
        expect.objectContaining({ page: 1, limit: 50 }),
      );
      const item = body.data.find((x) => x.id === first)!;
      expect(item.submittedAt).toEqual(expect.any(String));
      expect(item.reviewingBy).toBeNull();

      // editor2 sees the editor's own article.
      const res2 = await ctx
        .http()
        .get(`${API}/reviews/queue?limit=50`)
        .set(auth('editor2'))
        .expect(200);
      expect(
        (res2.body as { data: QueueItem[] }).data.map((x) => x.id),
      ).toContain(own);
    });

    it('writers and readers cannot see the queues (403)', async () => {
      for (const who of ['writer', 'reader']) {
        for (const path of ['queue', 'publish-queue']) {
          const res = await ctx
            .http()
            .get(`${API}/reviews/${path}`)
            .set(auth(who));
          expect(res.status).toBe(403);
        }
      }
    });

    it('review/start records the reviewer and notifies the author once per round', async () => {
      const id = await inReview('writer', 'Being reviewed');
      notify.mockClear();

      const s1 = await ctx
        .http()
        .post(`${API}/articles/${id}/review/start`)
        .set(auth('editor'))
        .expect(200);
      expect(s1.body).toEqual(
        expect.objectContaining({
          articleId: id,
          reviewingBy: { id: ids.editor, name: 'Test editor' },
          authorNotified: true,
        }),
      );
      expect(await statusOf(id)).toBe('UNDER_REVIEW');

      // Same editor again: no new notification. Another editor: recorded, not notified.
      await ctx
        .http()
        .post(`${API}/articles/${id}/review/start`)
        .set(auth('editor'))
        .expect(200);
      const s3 = await ctx
        .http()
        .post(`${API}/articles/${id}/review/start`)
        .set(auth('editor2'))
        .expect(200);
      expect((s3.body as { authorNotified: boolean }).authorNotified).toBe(
        false,
      );
      expect(
        notify.mock.calls.filter((c) => c[1].type === 'REVIEW_STARTED'),
      ).toHaveLength(1);
      expect(notify).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          type: 'REVIEW_STARTED',
          recipientIds: [ids.writer],
        }),
      );

      const q = await ctx
        .http()
        .get(`${API}/reviews/queue?limit=50`)
        .set(auth('admin'))
        .expect(200);
      const item = (q.body as { data: QueueItem[] }).data.find(
        (x) => x.id === id,
      );
      expect(item?.reviewingBy).toEqual({
        id: ids.editor2,
        name: 'Test editor2',
      });

      // New round after changes → notified again.
      await review(id, {
        decision: 'CHANGES_REQUESTED',
        feedback: 'More.',
      }).expect(200);
      await ctx
        .http()
        .patch(`${API}/articles/${id}`)
        .set(auth('writer'))
        .send({ excerpt: 'Changed' })
        .expect(200);
      await submit(id).expect(200);
      notify.mockClear();
      const s4 = await ctx
        .http()
        .post(`${API}/articles/${id}/review/start`)
        .set(auth('editor'))
        .expect(200);
      expect((s4.body as { authorNotified: boolean }).authorNotified).toBe(
        true,
      );
    });

    it('review/start on a non-review article → 409; writer → 403; missing → 404', async () => {
      const draft = await fixture(ArticleStatus.DRAFT);
      const r1 = await ctx
        .http()
        .post(`${API}/articles/${draft}/review/start`)
        .set(auth('editor'));
      expect(r1.status).toBe(409);
      expectErrorShape(r1.body, 409, 'INVALID_TRANSITION');
      const r2 = await ctx
        .http()
        .post(`${API}/articles/${draft}/review/start`)
        .set(auth('writer'));
      expect(r2.status).toBe(403);
      const r3 = await ctx
        .http()
        .post(`${API}/articles/${MISSING}/review/start`)
        .set(auth('editor'));
      expect(r3.status).toBe(404);
    });

    it('review history: author, editors and admins only', async () => {
      const id = await inReview();
      await ctx
        .http()
        .get(`${API}/articles/${id}/reviews`)
        .set(auth('editor'))
        .expect(200);
      await ctx
        .http()
        .get(`${API}/articles/${id}/reviews`)
        .set(auth('admin'))
        .expect(200);
      const other = await ctx
        .http()
        .get(`${API}/articles/${id}/reviews`)
        .set(auth('writer2'));
      expect(other.status).toBe(404);
      const reader = await ctx
        .http()
        .get(`${API}/articles/${id}/reviews`)
        .set(auth('reader'));
      expect(reader.status).toBe(403);
    });

    it('editors can open non-draft articles by id but not drafts', async () => {
      for (const status of [
        ArticleStatus.UNDER_REVIEW,
        ArticleStatus.APPROVED,
        ArticleStatus.CHANGES_REQUESTED,
        ArticleStatus.REJECTED,
        ArticleStatus.PUBLISHED,
      ]) {
        const id = await fixture(status);
        await ctx
          .http()
          .get(`${API}/articles/${id}`)
          .set(auth('editor'))
          .expect(200);
      }
      const draft = await fixture(ArticleStatus.DRAFT);
      const res = await ctx
        .http()
        .get(`${API}/articles/${draft}`)
        .set(auth('editor'));
      expect(res.status).toBe(404);
    });

    it('decision on a missing article → 404; unknown decision → 400', async () => {
      const r1 = await review(MISSING, { decision: 'APPROVED' });
      expect(r1.status).toBe(404);
      const id = await inReview();
      const r2 = await review(id, { decision: 'MAYBE' });
      expect(r2.status).toBe(400);
      expectErrorShape(r2.body, 400, 'VALIDATION_ERROR');
    });
  });
});
