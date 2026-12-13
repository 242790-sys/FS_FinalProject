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
  setArticleStatus,
  TestContext,
} from './utils/test-app';

interface ArticleBody {
  id: string;
  title: string;
  slug: string | null;
  excerpt: string;
  bodyHtml?: string;
  status: string;
  readingMinutes: number;
  category: { id: string; slug: string } | null;
  tags: { name: string; slug: string }[];
  author: { id: string; name: string; avatarUrl: string | null };
  publishedAt: string | null;
}

interface ListBody {
  data: ArticleBody[];
  meta: { page: number; limit: number; total: number; totalPages: number };
}

const MISSING = '00000000-0000-4000-8000-000000000000';

describe('Articles (e2e)', () => {
  let ctx: TestContext;
  const ids: Record<string, string> = {};
  const sessions: Record<string, LoginResult> = {};
  let techId: string;
  let sportId: string;

  beforeAll(async () => {
    ctx = await createTestApp();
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
    techId = await insertCategory(ctx.dataSource, {
      name: 'Technology',
      slug: 'tech',
      aiLabel: 'tech',
    });
    sportId = await insertCategory(ctx.dataSource, {
      name: 'Sport',
      slug: 'sport',
    });
  });

  afterAll(async () => {
    await ctx?.app.close();
  });

  const auth = (key: string) => ({
    Authorization: `Bearer ${sessions[key].accessToken}`,
  });

  const createDraft = async (
    who = 'writer',
    body: Record<string, unknown> = { title: 'A draft' },
  ): Promise<ArticleBody> => {
    const res = await ctx
      .http()
      .post(`${API}/articles`)
      .set(auth(who))
      .send(body)
      .expect(201);
    return res.body as ArticleBody;
  };

  describe('role checks', () => {
    it('401 without a token on protected endpoints', async () => {
      const draft = await createDraft();
      for (const [method, url] of [
        ['post', `${API}/articles`],
        ['get', `${API}/articles/${draft.id}`],
        ['patch', `${API}/articles/${draft.id}`],
        ['delete', `${API}/articles/${draft.id}`],
        ['get', `${API}/me/articles`],
      ] as const) {
        const res = await ctx.http()[method](url).send({ title: 'x' });
        expect(res.status).toBe(401);
        expectErrorShape(res.body, 401, 'UNAUTHORIZED');
      }
    });

    it('readers cannot write, open by id or list "my" articles (403)', async () => {
      const draft = await createDraft();
      for (const [method, url] of [
        ['post', `${API}/articles`],
        ['get', `${API}/articles/${draft.id}`],
        ['patch', `${API}/articles/${draft.id}`],
        ['delete', `${API}/articles/${draft.id}`],
        ['get', `${API}/me/articles`],
      ] as const) {
        const res = await ctx
          .http()
          [method](url)
          .set(auth('reader'))
          .send({ title: 'x' });
        expect(res.status).toBe(403);
        expectErrorShape(res.body, 403, 'FORBIDDEN');
      }
    });

    it('editors cannot create, edit, delete or list "my" articles (403)', async () => {
      const draft = await createDraft();
      for (const [method, url] of [
        ['post', `${API}/articles`],
        ['patch', `${API}/articles/${draft.id}`],
        ['delete', `${API}/articles/${draft.id}`],
        ['get', `${API}/me/articles`],
      ] as const) {
        const res = await ctx
          .http()
          [method](url)
          .set(auth('editor'))
          .send({ title: 'x' });
        expect(res.status).toBe(403);
      }
    });

    it('public endpoints need no token', async () => {
      await ctx.http().get(`${API}/articles`).expect(200);
      await ctx.http().get(`${API}/articles/slug/nothing-here`).expect(404);
    });
  });

  describe('POST /articles', () => {
    it('creates a DRAFT owned by the caller, sanitised, with derived fields', async () => {
      const words = Array(300).fill('word').join(' ');
      const article = await createDraft('writer', {
        title: '  My first piece ',
        bodyHtml: `<p>${words}</p><img src=x onerror=alert(1)><script>alert(1)</script>`,
        categoryId: techId,
        tags: ['  Machine   Learning ', 'machine-learning', 'AI'],
      });
      expect(article.status).toBe('DRAFT');
      expect(article.title).toBe('My first piece');
      expect(article.slug).toBeNull();
      expect(article.author).toEqual({
        id: ids.writer,
        name: 'Test writer',
        avatarUrl: null,
      });
      expect(article.category).toMatchObject({ id: techId, slug: 'tech' });
      expect(article.bodyHtml).toBe(`<p>${words}</p>`);
      expect(article.bodyHtml).not.toMatch(/onerror|script|alert/);
      expect(article.readingMinutes).toBe(2);
      expect(article.excerpt.endsWith('…')).toBe(true);
      expect(article.excerpt.length).toBeLessThanOrEqual(201);
      expect(article.tags.map((t) => t.slug).sort()).toEqual([
        'ai',
        'machine-learning',
      ]);
      expect(
        article.tags.find((t) => t.slug === 'machine-learning')?.name,
      ).toBe('Machine Learning');

      const logs = await ctx
        .http()
        .get(`${API}/admin/activity-logs?action=ARTICLE_CREATED`)
        .set(auth('admin'))
        .expect(200);
      expect(
        (logs.body as { data: { entityId: string }[] }).data.map(
          (l) => l.entityId,
        ),
      ).toContain(article.id);
    });

    it('admins may create articles too', async () => {
      const article = await createDraft('admin', { title: 'Admin note' });
      expect(article.author.id).toBe(ids.admin);
    });

    it.each([
      ['status', { status: 'PUBLISHED' }],
      ['authorId', { authorId: MISSING }],
      ['viewCount', { viewCount: 99 }],
      ['publishedAt', { publishedAt: '2026-01-01' }],
      ['slug', { slug: 'mine' }],
    ])('rejects %s in the body (400)', async (field, extra) => {
      const res = await ctx
        .http()
        .post(`${API}/articles`)
        .set(auth('writer'))
        .send({ title: 'x', ...extra })
        .expect(400);
      expectErrorShape(res.body, 400, 'VALIDATION_ERROR');
      expect(
        (res.body as { details: { field: string }[] }).details[0].field,
      ).toBe(field);
    });

    it('requires a title and validates lengths and category', async () => {
      await ctx
        .http()
        .post(`${API}/articles`)
        .set(auth('writer'))
        .send({ title: '   ' })
        .expect(400);
      await ctx
        .http()
        .post(`${API}/articles`)
        .set(auth('writer'))
        .send({ title: 'x'.repeat(151) })
        .expect(400);
      const res = await ctx
        .http()
        .post(`${API}/articles`)
        .set(auth('writer'))
        .send({ title: 'x', categoryId: MISSING })
        .expect(400);
      expect(
        (res.body as { details: { field: string }[] }).details[0].field,
      ).toBe('categoryId');
    });

    it('rejects more than 5 distinct tags with TOO_MANY_TAGS', async () => {
      const res = await ctx
        .http()
        .post(`${API}/articles`)
        .set(auth('writer'))
        .send({ title: 'Tags', tags: ['a', 'b', 'c', 'd', 'e', 'f'] })
        .expect(400);
      expectErrorShape(res.body, 400, 'TOO_MANY_TAGS');
      // Duplicates collapse, so this is 5 distinct tags.
      await createDraft('writer', {
        title: 'Five tags',
        tags: ['a', 'b', 'c', 'd', 'e', 'E', ' a '],
      });
    });
  });

  describe('PATCH /articles/:id', () => {
    it('the author can save a draft; status stays DRAFT', async () => {
      const draft = await createDraft();
      const res = await ctx
        .http()
        .patch(`${API}/articles/${draft.id}`)
        .set(auth('writer'))
        .send({
          title: 'Renamed',
          bodyHtml: '<p>Hello <a href="https://example.com">x</a></p>',
          categoryId: sportId,
          tags: ['Running'],
        })
        .expect(200);
      const body = res.body as ArticleBody;
      expect(body.status).toBe('DRAFT');
      expect(body.title).toBe('Renamed');
      expect(body.bodyHtml).toBe(
        '<p>Hello <a href="https://example.com" rel="noopener noreferrer nofollow">x</a></p>',
      );
      expect(body.category?.slug).toBe('sport');
      expect(body.tags.map((t) => t.slug)).toEqual(['running']);
    });

    it('rejects status in the body with 400', async () => {
      const draft = await createDraft();
      const res = await ctx
        .http()
        .patch(`${API}/articles/${draft.id}`)
        .set(auth('writer'))
        .send({ status: 'APPROVED' })
        .expect(400);
      expectErrorShape(res.body, 400, 'VALIDATION_ERROR');
      expect(
        (res.body as { details: { field: string }[] }).details[0].field,
      ).toBe('status');
    });

    it("a writer cannot see, edit or delete another writer's article (404)", async () => {
      const draft = await createDraft('writer');
      await ctx
        .http()
        .get(`${API}/articles/${draft.id}`)
        .set(auth('writer2'))
        .expect(404);
      const res = await ctx
        .http()
        .patch(`${API}/articles/${draft.id}`)
        .set(auth('writer2'))
        .send({ title: 'Mine now' })
        .expect(404);
      expectErrorShape(res.body, 404, 'NOT_FOUND');
      await ctx
        .http()
        .delete(`${API}/articles/${draft.id}`)
        .set(auth('writer2'))
        .expect(404);
    });

    it('an admin who is not the author cannot edit content (403)', async () => {
      const draft = await createDraft('writer');
      const res = await ctx
        .http()
        .patch(`${API}/articles/${draft.id}`)
        .set(auth('admin'))
        .send({ title: 'Admin edit' })
        .expect(403);
      expectErrorShape(res.body, 403, 'NOT_ARTICLE_AUTHOR');
    });

    it.each([
      ArticleStatus.UNDER_REVIEW,
      ArticleStatus.APPROVED,
      ArticleStatus.PUBLISHED,
      ArticleStatus.REJECTED,
    ])('returns 409 ARTICLE_LOCKED in %s', async (status) => {
      const id = await insertArticle(ctx.dataSource, {
        authorId: ids.writer,
        title: `Locked ${status}`,
        status,
        categoryId: techId,
        slug:
          status === ArticleStatus.PUBLISHED ? `locked-${Date.now()}` : null,
      });
      const res = await ctx
        .http()
        .patch(`${API}/articles/${id}`)
        .set(auth('writer'))
        .send({ title: 'Sneaky edit' })
        .expect(409);
      expectErrorShape(res.body, 409, 'ARTICLE_LOCKED');
    });

    it('a save in CHANGES_REQUESTED moves the article back to DRAFT and logs from/to', async () => {
      const draft = await createDraft('writer', {
        title: 'Needs work',
        categoryId: techId,
      });
      await setArticleStatus(
        ctx.dataSource,
        draft.id,
        ArticleStatus.CHANGES_REQUESTED,
      );
      const res = await ctx
        .http()
        .patch(`${API}/articles/${draft.id}`)
        .set(auth('writer'))
        .send({ excerpt: 'Fixed it.' })
        .expect(200);
      expect((res.body as ArticleBody).status).toBe('DRAFT');
      expect((res.body as ArticleBody).excerpt).toBe('Fixed it.');

      const logs = await ctx
        .http()
        .get(`${API}/admin/activity-logs?action=ARTICLE_UPDATED`)
        .set(auth('admin'))
        .expect(200);
      const entry = (
        logs.body as {
          data: { entityId: string; meta: Record<string, unknown> }[];
        }
      ).data.find((l) => l.entityId === draft.id);
      expect(entry?.meta).toMatchObject({
        from: 'CHANGES_REQUESTED',
        to: 'DRAFT',
      });
    });

    it('returns 404 for a missing or malformed id', async () => {
      await ctx
        .http()
        .patch(`${API}/articles/${MISSING}`)
        .set(auth('writer'))
        .send({ title: 'x' })
        .expect(404);
      await ctx
        .http()
        .patch(`${API}/articles/nope`)
        .set(auth('writer'))
        .send({ title: 'x' })
        .expect(404);
    });
  });

  describe('DELETE /articles/:id', () => {
    it('the author soft-deletes a draft; it then 404s', async () => {
      const draft = await createDraft();
      await ctx
        .http()
        .delete(`${API}/articles/${draft.id}`)
        .set(auth('writer'))
        .expect(204);
      await ctx
        .http()
        .get(`${API}/articles/${draft.id}`)
        .set(auth('writer'))
        .expect(404);
      const rows: { deleted_at: Date | null }[] = await ctx.dataSource.query(
        'SELECT deleted_at FROM articles WHERE id = $1',
        [draft.id],
      );
      expect(rows[0].deleted_at).not.toBeNull();
    });

    it('the author cannot delete outside DRAFT (409)', async () => {
      const draft = await createDraft();
      await setArticleStatus(
        ctx.dataSource,
        draft.id,
        ArticleStatus.CHANGES_REQUESTED,
      );
      const res = await ctx
        .http()
        .delete(`${API}/articles/${draft.id}`)
        .set(auth('writer'))
        .expect(409);
      expectErrorShape(res.body, 409, 'ARTICLE_LOCKED');
    });

    it('an admin can delete a published article', async () => {
      const id = await insertArticle(ctx.dataSource, {
        authorId: ids.writer,
        title: 'Going away',
        status: ArticleStatus.PUBLISHED,
        categoryId: techId,
        slug: 'going-away',
      });
      await ctx.http().get(`${API}/articles/slug/going-away`).expect(200);
      await ctx
        .http()
        .delete(`${API}/articles/${id}`)
        .set(auth('admin'))
        .expect(204);
      await ctx.http().get(`${API}/articles/slug/going-away`).expect(404);
    });
  });

  describe('GET /articles/:id', () => {
    it('editors see submitted articles but not drafts; admins see both', async () => {
      const draft = await createDraft();
      await ctx
        .http()
        .get(`${API}/articles/${draft.id}`)
        .set(auth('editor'))
        .expect(404);
      await ctx
        .http()
        .get(`${API}/articles/${draft.id}`)
        .set(auth('admin'))
        .expect(200);

      const submitted = await insertArticle(ctx.dataSource, {
        authorId: ids.writer,
        title: 'In review',
        status: ArticleStatus.UNDER_REVIEW,
        categoryId: techId,
      });
      const res = await ctx
        .http()
        .get(`${API}/articles/${submitted}`)
        .set(auth('editor'))
        .expect(200);
      expect((res.body as ArticleBody).bodyHtml).toBeDefined();
    });
  });

  describe('GET /me/articles', () => {
    it('lists only the caller’s articles, filterable by status', async () => {
      await createDraft('writer2', { title: 'W2 draft' });
      const cr = await createDraft('writer2', { title: 'W2 revise' });
      await setArticleStatus(
        ctx.dataSource,
        cr.id,
        ArticleStatus.CHANGES_REQUESTED,
      );

      const all = await ctx
        .http()
        .get(`${API}/me/articles`)
        .set(auth('writer2'))
        .expect(200);
      const allBody = all.body as ListBody;
      expect(allBody.data.every((a) => a.author.id === ids.writer2)).toBe(true);
      expect(allBody.data[0]).not.toHaveProperty('bodyHtml');

      const filtered = await ctx
        .http()
        .get(`${API}/me/articles?status=changes_requested`)
        .set(auth('writer2'))
        .expect(200);
      expect((filtered.body as ListBody).data.map((a) => a.id)).toEqual([
        cr.id,
      ]);

      await ctx
        .http()
        .get(`${API}/me/articles?status=DRAFT,BOGUS`)
        .set(auth('writer2'))
        .expect(400);
    });
  });

  describe('public feed', () => {
    let readerAuthor: string;

    beforeAll(async () => {
      readerAuthor = await insertUser(ctx.dataSource, {
        email: 'feed@sonder.test',
        role: Role.WRITER,
        name: 'Feed Writer',
      });
      const day = 86_400_000;
      const now = Date.now();
      const old = await insertArticle(ctx.dataSource, {
        authorId: readerAuthor,
        title: 'Old football story',
        status: ArticleStatus.PUBLISHED,
        categoryId: sportId,
        slug: 'old-football-story',
        bodyText: 'Football clubs and volunteers on a rainy Sunday.',
        publishedAt: new Date(now - 30 * day),
        viewCount: 500,
      });
      await insertArticle(ctx.dataSource, {
        authorId: readerAuthor,
        title: 'New compiler release',
        status: ArticleStatus.PUBLISHED,
        categoryId: techId,
        slug: 'new-compiler-release',
        bodyText: 'The compiler now supports faster builds.',
        publishedAt: new Date(now - day),
        viewCount: 5,
      });
      for (const status of [
        ArticleStatus.DRAFT,
        ArticleStatus.UNDER_REVIEW,
        ArticleStatus.APPROVED,
        ArticleStatus.REJECTED,
      ]) {
        await insertArticle(ctx.dataSource, {
          authorId: readerAuthor,
          title: `Hidden ${status}`,
          status,
          categoryId: techId,
        });
      }
      await ctx.dataSource.query(
        `INSERT INTO tags (name, slug) VALUES ('Football', 'football')`,
      );
      await ctx.dataSource.query(
        `INSERT INTO article_tags (article_id, tag_id)
         SELECT $1, id FROM tags WHERE slug = 'football'`,
        [old],
      );
    });

    const feed = async (qs: string): Promise<ListBody> => {
      const res = await ctx
        .http()
        .get(`${API}/articles?author=${readerAuthor}&${qs}`)
        .expect(200);
      return res.body as ListBody;
    };

    it('returns only PUBLISHED articles, newest first, without bodies', async () => {
      const body = await feed('');
      expect(body.data.map((a) => a.title)).toEqual([
        'New compiler release',
        'Old football story',
      ]);
      expect(body.data.every((a) => a.status === 'PUBLISHED')).toBe(true);
      expect(body.data[0]).not.toHaveProperty('bodyHtml');
      expect(body.meta).toEqual({
        page: 1,
        limit: 10,
        total: 2,
        totalPages: 1,
      });

      const everything = await ctx.http().get(`${API}/articles?limit=50`);
      expect(
        (everything.body as ListBody).data.every(
          (a) => a.status === 'PUBLISHED',
        ),
      ).toBe(true);
    });

    it('filters by category, tags and date range', async () => {
      expect((await feed('category=sport')).data.map((a) => a.slug)).toEqual([
        'old-football-story',
      ]);
      expect((await feed('category=nope')).data).toHaveLength(0);
      expect(
        (await feed('tags=football,other')).data.map((a) => a.slug),
      ).toEqual(['old-football-story']);
      const from = new Date(Date.now() - 7 * 86_400_000)
        .toISOString()
        .slice(0, 10);
      expect((await feed(`from=${from}`)).data.map((a) => a.slug)).toEqual([
        'new-compiler-release',
      ]);
    });

    it('sorts by oldest and popular, and paginates', async () => {
      expect((await feed('sort=oldest')).data[0].slug).toBe(
        'old-football-story',
      );
      expect((await feed('sort=popular')).data[0].slug).toBe(
        'old-football-story',
      );
      const page2 = await feed('limit=1&page=2');
      expect(page2.data).toHaveLength(1);
      expect(page2.meta).toEqual({
        page: 2,
        limit: 1,
        total: 2,
        totalPages: 2,
      });
    });

    it('supports full-text search', async () => {
      expect((await feed('q=compiler')).data.map((a) => a.slug)).toEqual([
        'new-compiler-release',
      ]);
      expect((await feed('q=volunteers&sort=relevance')).data[0].slug).toBe(
        'old-football-story',
      );
    });

    it('validates query parameters', async () => {
      await ctx.http().get(`${API}/articles?sort=random`).expect(400);
      await ctx.http().get(`${API}/articles?limit=51`).expect(400);
      await ctx.http().get(`${API}/articles?author=nope`).expect(400);
      await ctx.http().get(`${API}/articles?from=yesterday`).expect(400);
    });

    it('GET /articles/slug/:slug returns a published article with its body', async () => {
      const res = await ctx
        .http()
        .get(`${API}/articles/slug/new-compiler-release`)
        .expect(200);
      const body = res.body as ArticleBody;
      expect(body.bodyHtml).toContain('compiler');
      expect(body.author.name).toBe('Feed Writer');
      expect(body.category?.slug).toBe('tech');
    });
  });
});
