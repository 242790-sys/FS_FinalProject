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

interface Totals {
  views: number;
  comments: number;
  likes: number;
  published: number;
}

interface WriterBody {
  range: string;
  from: string;
  to: string;
  totals: Totals;
  previousTotals: Totals;
  viewsPerDay: { date: string; views: number }[];
  articles: {
    id: string;
    title: string;
    slug: string | null;
    status: string;
    publishedAt: string | null;
    views: number;
    comments: number;
    likes: number;
    totalViews: number;
  }[];
  mostPopular: {
    id: string;
    title: string;
    slug: string;
    views: number;
  } | null;
}

interface EditorBody {
  range: string;
  pendingReviews: number;
  awaitingPublish: number;
  avgTimeInReviewHours: number | null;
  decisionsPerWeek: {
    week: string;
    approved: number;
    changesRequested: number;
    rejected: number;
  }[];
  myDecisions: number;
  recentActivity: {
    at: string;
    actor: { id: string; name: string };
    action: string;
    article: { id: string; title: string };
  }[];
}

interface AdminBody {
  range: string;
  usersByRole: { role: string; count: number }[];
  registrationsPerWeek: { week: string; count: number }[];
  articlesByStatus: { status: string; count: number }[];
  publishedPerWeek: { week: string; count: number }[];
  commentsPerWeek: { week: string; count: number }[];
  viewsPerWeek: { week: string; count: number }[];
  topCategories: {
    slug: string;
    name: string;
    published: number;
    views: number;
  }[];
  totals: {
    users: number;
    publishedArticles: number;
    comments: number;
    views: number;
  };
}

const MISSING = '00000000-0000-4000-8000-000000000000';
const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36';

function cookieList(header: unknown): string[] {
  return Array.isArray(header)
    ? (header as string[])
    : typeof header === 'string'
      ? [header]
      : [];
}

function visitorCookie(header: unknown): string | undefined {
  return cookieList(header).find((c) => c.startsWith('sid_v='));
}

const sum = (xs: { count: number }[]) => xs.reduce((s, x) => s + x.count, 0);

/** M8: view tracking (POST /articles/:id/view) and /analytics/* (FR-10). */
describe('Views and analytics (e2e)', () => {
  let ctx: TestContext;
  const ids: Record<string, string> = {};
  const sessions: Record<string, LoginResult> = {};
  let categoryId: string;
  let mine: string;
  let theirs: string;
  let draft: string;

  beforeAll(async () => {
    ctx = await createTestApp({
      THROTTLE_VIEW_LIMIT: '10000',
      ANALYTICS_CACHE_TTL_MS: '0',
    });
    for (const [key, role] of [
      ['admin', Role.ADMIN],
      ['editor', Role.EDITOR],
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
    mine = await insertArticle(ctx.dataSource, {
      authorId: ids.writer,
      title: 'Counted carefully',
      status: ArticleStatus.PUBLISHED,
      categoryId,
      slug: 'counted-carefully',
    });
    theirs = await insertArticle(ctx.dataSource, {
      authorId: ids.writer2,
      title: 'Somebody else wrote this',
      status: ArticleStatus.PUBLISHED,
      categoryId,
      slug: 'somebody-else-wrote-this',
    });
    draft = await insertArticle(ctx.dataSource, {
      authorId: ids.writer,
      title: 'Not out yet',
    });
  });

  afterAll(async () => {
    await ctx?.app.close();
  });

  const auth = (key: string) => ({
    Authorization: `Bearer ${sessions[key].accessToken}`,
  });

  const view = (articleId: string) =>
    ctx
      .http()
      .post(`${API}/articles/${articleId}/view`)
      .set('User-Agent', BROWSER_UA);

  const viewCount = async (articleId: string): Promise<number> => {
    const rows: { view_count: number }[] = await ctx.dataSource.query(
      'SELECT view_count FROM articles WHERE id = $1',
      [articleId],
    );
    return rows[0].view_count;
  };

  const viewRows = async (articleId: string): Promise<number> => {
    const rows: { n: string }[] = await ctx.dataSource.query(
      'SELECT count(*) AS n FROM article_views WHERE article_id = $1',
      [articleId],
    );
    return Number(rows[0].n);
  };

  describe('POST /articles/:id/view', () => {
    let cookie: string;

    it('counts an anonymous view and sets an httpOnly SameSite=Lax sid_v cookie', async () => {
      const res = await view(mine).expect(204);
      const set = visitorCookie(res.headers['set-cookie']);
      expect(set).toBeDefined();
      expect(set).toMatch(/^sid_v=[0-9a-f]{32};/);
      expect(set).toMatch(/HttpOnly/i);
      expect(set).toMatch(/SameSite=Lax/i);
      expect(set).toMatch(/Max-Age=31536000/i);
      cookie = set!.split(';')[0];
      expect(await viewCount(mine)).toBe(1);

      // Only an HMAC of the cookie is stored, never the cookie value or an IP.
      const rows: { viewer_id: string | null; visitor_key: string }[] =
        await ctx.dataSource.query(
          'SELECT viewer_id, visitor_key FROM article_views WHERE article_id = $1',
          [mine],
        );
      expect(rows).toHaveLength(1);
      expect(rows[0].viewer_id).toBeNull();
      expect(rows[0].visitor_key).toMatch(/^[0-9a-f]{64}$/);
      expect(rows[0].visitor_key).not.toContain(cookie.slice(6));
    });

    it('de-duplicates the same visitor within 30 minutes and keeps the cookie', async () => {
      const res = await view(mine).set('Cookie', cookie).expect(204);
      expect(visitorCookie(res.headers['set-cookie'])).toBeUndefined();
      expect(await viewCount(mine)).toBe(1);
      expect(await viewRows(mine)).toBe(1);
    });

    it('a different visitor (no cookie) counts', async () => {
      await view(mine).expect(204);
      expect(await viewCount(mine)).toBe(2);
    });

    it('a logged-in reader counts once per 30 minutes, with no cookie issued', async () => {
      const res = await view(mine).set(auth('reader')).expect(204);
      expect(visitorCookie(res.headers['set-cookie'])).toBeUndefined();
      await view(mine).set(auth('reader')).expect(204);
      expect(await viewCount(mine)).toBe(3);

      // Push the reader's view back past the window: the next one counts again.
      await ctx.dataSource.query(
        `UPDATE article_views SET viewed_at = now() - interval '31 minutes'
          WHERE article_id = $1 AND viewer_id = $2`,
        [mine, ids.reader],
      );
      await view(mine).set(auth('reader')).expect(204);
      expect(await viewCount(mine)).toBe(4);
    });

    it("ignores the author's own views", async () => {
      await view(mine).set(auth('writer')).expect(204);
      expect(await viewCount(mine)).toBe(4);
      expect(await viewRows(mine)).toBe(4);
    });

    it('ignores obvious bots', async () => {
      await ctx
        .http()
        .post(`${API}/articles/${mine}/view`)
        .set(
          'User-Agent',
          'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
        )
        .expect(204);
      expect(await viewCount(mine)).toBe(4);
    });

    it('404 for drafts, unknown and malformed ids (nothing recorded)', async () => {
      const res = await view(draft).expect(404);
      expectErrorShape(res.body, 404, 'NOT_FOUND');
      await view(MISSING).expect(404);
      await view('not-a-uuid').expect(404);
      expect(await viewRows(draft)).toBe(0);
    });

    it('counts views on another writer’s article separately', async () => {
      await view(theirs).set(auth('reader')).expect(204);
      await view(theirs).set(auth('writer')).expect(204);
      expect(await viewCount(theirs)).toBe(2);
    });

    it('`popular` sort still orders by view_count/likes', async () => {
      const res = await ctx
        .http()
        .get(`${API}/articles?sort=popular`)
        .expect(200);
      const body = res.body as { data: { id: string }[] };
      expect(body.data.map((a) => a.id)).toEqual([mine, theirs]);
    });
  });

  describe('GET /analytics/writer', () => {
    it('returns only the caller’s own articles and in-range totals', async () => {
      const res = await ctx
        .http()
        .get(`${API}/analytics/writer?range=7d`)
        .set(auth('writer'))
        .expect(200);
      const body = res.body as WriterBody;
      expect(body.range).toBe('7d');
      expect(body.totals).toEqual({
        views: 4,
        comments: 0,
        likes: 0,
        published: 1,
      });
      expect(body.previousTotals).toEqual({
        views: 0,
        comments: 0,
        likes: 0,
        published: 0,
      });
      expect(body.viewsPerDay).toHaveLength(7);
      expect(body.viewsPerDay.reduce((s, d) => s + d.views, 0)).toBe(4);
      expect(body.viewsPerDay.at(-1)!.date).toBe(body.to);
      expect(body.articles.map((a) => a.id)).toEqual([mine]);
      expect(body.articles[0]).toEqual(
        expect.objectContaining({
          slug: 'counted-carefully',
          status: 'PUBLISHED',
          views: 4,
          totalViews: 4,
        }),
      );
      expect(body.mostPopular).toEqual({
        id: mine,
        title: 'Counted carefully',
        slug: 'counted-carefully',
        views: 4,
      });
    });

    it('defaults to 30d and another writer sees only their own data', async () => {
      const res = await ctx
        .http()
        .get(`${API}/analytics/writer`)
        .set(auth('writer2'))
        .expect(200);
      const body = res.body as WriterBody;
      expect(body.range).toBe('30d');
      expect(body.viewsPerDay).toHaveLength(30);
      expect(body.articles.map((a) => a.id)).toEqual([theirs]);
      // The reader's view and writer's view (writer is not the author here).
      expect(body.totals.views).toBe(2);
    });

    it('a writer with nothing published gets zeros and mostPopular null', async () => {
      const res = await ctx
        .http()
        .get(`${API}/analytics/writer?range=90d`)
        .set(auth('admin'))
        .expect(200);
      const body = res.body as WriterBody;
      expect(body.viewsPerDay).toHaveLength(90);
      expect(body.articles).toEqual([]);
      expect(body.mostPopular).toBeNull();
      expect(body.totals.views).toBe(0);
    });

    it('400 for an unknown range', async () => {
      const res = await ctx
        .http()
        .get(`${API}/analytics/writer?range=1y`)
        .set(auth('writer'))
        .expect(400);
      expectErrorShape(res.body, 400);
    });

    it('403 for readers and editors, 401 without a token', async () => {
      await ctx
        .http()
        .get(`${API}/analytics/writer`)
        .set(auth('reader'))
        .expect(403);
      await ctx
        .http()
        .get(`${API}/analytics/writer`)
        .set(auth('editor'))
        .expect(403);
      await ctx.http().get(`${API}/analytics/writer`).expect(401);
    });
  });

  describe('GET /analytics/editor', () => {
    let reviewed: string;

    beforeAll(async () => {
      await insertArticle(ctx.dataSource, {
        authorId: ids.writer,
        title: 'Waiting in the queue',
        status: ArticleStatus.UNDER_REVIEW,
        categoryId,
      });
      reviewed = await insertArticle(ctx.dataSource, {
        authorId: ids.writer2,
        title: 'Approved and waiting',
        status: ArticleStatus.APPROVED,
        categoryId,
      });
      // Submitted 10 hours before the decision.
      await ctx.dataSource.query(
        `INSERT INTO activity_logs (actor_id, action, entity_type, entity_id, metadata, created_at)
         VALUES ($1, 'ARTICLE_SUBMITTED', 'ARTICLE', $2, '{}'::jsonb, now() - interval '12 hours'),
                ($3, 'ARTICLE_APPROVED',  'ARTICLE', $2, '{}'::jsonb, now() - interval '2 hours')`,
        [ids.writer2, reviewed, ids.editor],
      );
      await ctx.dataSource.query(
        `INSERT INTO article_reviews (article_id, reviewer_id, version_number, decision, created_at)
         VALUES ($1, $2, 1, 'APPROVED', now() - interval '2 hours')`,
        [reviewed, ids.editor],
      );
    });

    it('returns queue counts, time in review, decisions per week and recent activity', async () => {
      const res = await ctx
        .http()
        .get(`${API}/analytics/editor?range=30d`)
        .set(auth('editor'))
        .expect(200);
      const body = res.body as EditorBody;
      expect(body.pendingReviews).toBe(1);
      expect(body.awaitingPublish).toBe(1);
      expect(body.avgTimeInReviewHours).toBeCloseTo(10, 1);
      expect(body.myDecisions).toBe(1);
      const weeks = body.decisionsPerWeek;
      expect(weeks.length).toBeGreaterThanOrEqual(5);
      for (const w of weeks) {
        expect(new Date(`${w.week}T00:00:00Z`).getUTCDay()).toBe(1); // Monday
      }
      expect(weeks.reduce((s, w) => s + w.approved, 0)).toBe(1);
      expect(weeks.reduce((s, w) => s + w.rejected, 0)).toBe(0);
      expect(body.recentActivity[0]).toEqual({
        at: expect.any(String),
        actor: { id: ids.editor, name: 'Test editor' },
        action: 'ARTICLE_APPROVED',
        article: { id: reviewed, title: 'Approved and waiting' },
      });
      expect(body.recentActivity[1].action).toBe('ARTICLE_SUBMITTED');
    });

    it('admin may read it too; myDecisions is per caller', async () => {
      const res = await ctx
        .http()
        .get(`${API}/analytics/editor`)
        .set(auth('admin'))
        .expect(200);
      expect((res.body as EditorBody).myDecisions).toBe(0);
    });

    it('403 for writers and readers; 400 for a bad range', async () => {
      await ctx
        .http()
        .get(`${API}/analytics/editor`)
        .set(auth('writer'))
        .expect(403);
      await ctx
        .http()
        .get(`${API}/analytics/editor`)
        .set(auth('reader'))
        .expect(403);
      await ctx
        .http()
        .get(`${API}/analytics/editor?range=14d`)
        .set(auth('editor'))
        .expect(400);
    });
  });

  describe('GET /analytics/admin', () => {
    beforeAll(async () => {
      await ctx.dataSource.query(
        `INSERT INTO comments (article_id, author_id, body, state)
         VALUES ($1, $2, 'Visible comment', 'VISIBLE'),
                ($1, $2, 'Hidden comment', 'HIDDEN')`,
        [mine, ids.reader],
      );
    });

    it('returns platform totals that match the known inserts', async () => {
      const res = await ctx
        .http()
        .get(`${API}/analytics/admin?range=7d`)
        .set(auth('admin'))
        .expect(200);
      const body = res.body as AdminBody;
      expect(body.totals).toEqual({
        users: 5,
        publishedArticles: 2,
        comments: 1,
        views: 6,
      });
      expect(body.usersByRole).toEqual(
        expect.arrayContaining([
          { role: 'ADMIN', count: 1 },
          { role: 'EDITOR', count: 1 },
          { role: 'WRITER', count: 2 },
          { role: 'READER', count: 1 },
        ]),
      );
      const status = Object.fromEntries(
        body.articlesByStatus.map((s) => [s.status, s.count]),
      );
      expect(status).toEqual(
        expect.objectContaining({
          DRAFT: 1,
          UNDER_REVIEW: 1,
          APPROVED: 1,
          PUBLISHED: 2,
          REJECTED: 0,
        }),
      );
      expect(sum(body.registrationsPerWeek)).toBe(5);
      expect(sum(body.publishedPerWeek)).toBe(2);
      expect(sum(body.commentsPerWeek)).toBe(1);
      expect(sum(body.viewsPerWeek)).toBe(6);
      for (const w of body.viewsPerWeek) {
        expect(new Date(`${w.week}T00:00:00Z`).getUTCDay()).toBe(1);
      }
      expect(body.topCategories).toEqual([
        { slug: 'tech', name: 'Technology', published: 2, views: 6 },
      ]);
    });

    it('excludes soft-deleted articles', async () => {
      await ctx.dataSource.query(
        'UPDATE articles SET deleted_at = now() WHERE id = $1',
        [theirs],
      );
      const res = await ctx
        .http()
        .get(`${API}/analytics/admin`)
        .set(auth('admin'))
        .expect(200);
      const body = res.body as AdminBody;
      expect(body.totals.publishedArticles).toBe(1);
      expect(body.totals.views).toBe(4);
      await ctx.dataSource.query(
        'UPDATE articles SET deleted_at = NULL WHERE id = $1',
        [theirs],
      );
    });

    it('403 for editors, writers and readers; 400 for a bad range', async () => {
      for (const who of ['editor', 'writer', 'reader']) {
        const res = await ctx
          .http()
          .get(`${API}/analytics/admin`)
          .set(auth(who))
          .expect(403);
        expectErrorShape(res.body, 403);
      }
      await ctx
        .http()
        .get(`${API}/analytics/admin?range=all`)
        .set(auth('admin'))
        .expect(400);
    });
  });
});
