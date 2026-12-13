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

interface CategoryBody {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  aiLabel: string | null;
  publishedCount: number;
}

interface TagBody {
  id: string;
  name: string;
  slug: string;
  articleCount?: number;
}

describe('Categories & tags (e2e)', () => {
  let ctx: TestContext;
  const ids: Record<string, string> = {};
  const sessions: Record<string, LoginResult> = {};

  beforeAll(async () => {
    ctx = await createTestApp();
    for (const [key, role] of [
      ['admin', Role.ADMIN],
      ['editor', Role.EDITOR],
      ['writer', Role.WRITER],
      ['reader', Role.READER],
    ] as const) {
      ids[key] = await insertUser(ctx.dataSource, {
        email: `${key}@sonder.test`,
        role,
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

  describe('role checks on admin endpoints', () => {
    let categoryId: string;
    let tagId: string;

    beforeAll(async () => {
      categoryId = await insertCategory(ctx.dataSource, {
        name: 'Roles',
        slug: 'roles',
      });
      const rows: { id: string }[] = await ctx.dataSource.query(
        `INSERT INTO tags (name, slug) VALUES ('Role tag', 'role-tag') RETURNING id`,
      );
      tagId = rows[0].id;
    });

    const endpoints = () =>
      [
        ['post', `${API}/categories`, { name: 'Nope' }],
        ['patch', `${API}/categories/${categoryId}`, { name: 'Nope' }],
        ['delete', `${API}/categories/${categoryId}`, undefined],
        ['patch', `${API}/tags/${tagId}`, { name: 'Nope' }],
        ['delete', `${API}/tags/${tagId}`, undefined],
      ] as const;

    it('401 without a token', async () => {
      for (const [method, url, body] of endpoints()) {
        const res = await ctx.http()[method](url).send(body);
        expect(res.status).toBe(401);
      }
    });

    it.each(['reader', 'writer', 'editor'])('403 for %s', async (who) => {
      for (const [method, url, body] of endpoints()) {
        const res = await ctx.http()[method](url).set(auth(who)).send(body);
        expect(res.status).toBe(403);
        expectErrorShape(res.body, 403, 'FORBIDDEN');
      }
    });
  });

  describe('categories', () => {
    it('admin creates a category with an automatic slug', async () => {
      const res = await ctx
        .http()
        .post(`${API}/categories`)
        .set(auth('admin'))
        .send({
          name: ' Science & Health ',
          description: 'Bodies and labs.',
          aiLabel: 'SCIENCE',
        })
        .expect(201);
      expect(res.body).toMatchObject({
        name: 'Science & Health',
        slug: 'science-and-health',
        aiLabel: 'science',
        publishedCount: 0,
      });
    });

    it('rejects a duplicate name (case-insensitive) with 409', async () => {
      const res = await ctx
        .http()
        .post(`${API}/categories`)
        .set(auth('admin'))
        .send({ name: 'science & health' })
        .expect(409);
      expectErrorShape(res.body, 409, 'CATEGORY_EXISTS');
    });

    it('validates input', async () => {
      await ctx
        .http()
        .post(`${API}/categories`)
        .set(auth('admin'))
        .send({ name: '' })
        .expect(400);
      await ctx
        .http()
        .post(`${API}/categories`)
        .set(auth('admin'))
        .send({ name: 'x'.repeat(61) })
        .expect(400);
      await ctx
        .http()
        .post(`${API}/categories`)
        .set(auth('admin'))
        .send({ name: 'Ok', slug: 'chosen' })
        .expect(400);
    });

    it('rename updates the slug', async () => {
      const id = await insertCategory(ctx.dataSource, {
        name: 'Old Name',
        slug: 'old-name',
      });
      const res = await ctx
        .http()
        .patch(`${API}/categories/${id}`)
        .set(auth('admin'))
        .send({ name: 'New Name', aiLabel: null })
        .expect(200);
      expect(res.body).toMatchObject({ name: 'New Name', slug: 'new-name' });
    });

    it('public list includes published counts only', async () => {
      const id = await insertCategory(ctx.dataSource, {
        name: 'Counted',
        slug: 'counted',
      });
      await insertArticle(ctx.dataSource, {
        authorId: ids.writer,
        title: 'Live',
        status: ArticleStatus.PUBLISHED,
        categoryId: id,
        slug: 'live-counted',
      });
      await insertArticle(ctx.dataSource, {
        authorId: ids.writer,
        title: 'Draft',
        categoryId: id,
      });
      const res = await ctx.http().get(`${API}/categories`).expect(200);
      const counted = (res.body as CategoryBody[]).find(
        (c) => c.slug === 'counted',
      );
      expect(counted?.publishedCount).toBe(1);
    });

    it('delete returns 409 CATEGORY_IN_USE when any article uses it', async () => {
      const id = await insertCategory(ctx.dataSource, {
        name: 'In Use',
        slug: 'in-use',
      });
      await insertArticle(ctx.dataSource, {
        authorId: ids.writer,
        title: 'Only a draft',
        categoryId: id,
      });
      const res = await ctx
        .http()
        .delete(`${API}/categories/${id}`)
        .set(auth('admin'))
        .expect(409);
      expectErrorShape(res.body, 409, 'CATEGORY_IN_USE');
    });

    it('delete removes an unused category (204) and 404s after', async () => {
      const id = await insertCategory(ctx.dataSource, {
        name: 'Unused',
        slug: 'unused',
      });
      await ctx
        .http()
        .delete(`${API}/categories/${id}`)
        .set(auth('admin'))
        .expect(204);
      await ctx
        .http()
        .delete(`${API}/categories/${id}`)
        .set(auth('admin'))
        .expect(404);
    });
  });

  describe('tags', () => {
    let articleId: string;

    beforeAll(async () => {
      const categoryId = await insertCategory(ctx.dataSource, {
        name: 'Tech',
        slug: 'tech',
      });
      const res = await ctx
        .http()
        .post(`${API}/articles`)
        .set(auth('writer'))
        .send({
          title: 'Tagged draft',
          tags: ['Machine Learning', 'Machining', 'Python'],
        })
        .expect(201);
      articleId = (res.body as { id: string }).id;
      // A published article so "popular" has something to count.
      const live = await insertArticle(ctx.dataSource, {
        authorId: ids.writer,
        title: 'Published with tag',
        status: ArticleStatus.PUBLISHED,
        categoryId,
        slug: 'published-with-tag',
      });
      await ctx.dataSource.query(
        `INSERT INTO article_tags (article_id, tag_id)
         SELECT $1, id FROM tags WHERE slug = 'python'`,
        [live],
      );
    });

    it('creates tags on the fly and finds them by prefix', async () => {
      const res = await ctx.http().get(`${API}/tags?q=Mach`).expect(200);
      expect((res.body as TagBody[]).map((t) => t.slug).sort()).toEqual([
        'machine-learning',
        'machining',
      ]);
      const all = await ctx.http().get(`${API}/tags`).expect(200);
      expect((all.body as TagBody[]).length).toBeLessThanOrEqual(20);
      const none = await ctx.http().get(`${API}/tags?q=zzz`).expect(200);
      expect(none.body).toEqual([]);
    });

    it('popular counts only published articles', async () => {
      const res = await ctx.http().get(`${API}/tags/popular`).expect(200);
      const body = res.body as TagBody[];
      expect(body.map((t) => t.slug)).toEqual(['python']);
      expect(body[0].articleCount).toBe(1);
    });

    it('admin renames a tag; a clash is 409 TAG_EXISTS', async () => {
      const tags = (await ctx.http().get(`${API}/tags?q=machining`))
        .body as TagBody[];
      const res = await ctx
        .http()
        .patch(`${API}/tags/${tags[0].id}`)
        .set(auth('admin'))
        .send({ name: 'Machine Tools' })
        .expect(200);
      expect(res.body).toMatchObject({
        name: 'Machine Tools',
        slug: 'machine-tools',
      });
      const clash = await ctx
        .http()
        .patch(`${API}/tags/${tags[0].id}`)
        .set(auth('admin'))
        .send({ name: 'python' })
        .expect(409);
      expectErrorShape(clash.body, 409, 'TAG_EXISTS');
    });

    it('admin deletes a tag and it disappears from articles', async () => {
      const tags = (await ctx.http().get(`${API}/tags?q=python`))
        .body as TagBody[];
      await ctx
        .http()
        .delete(`${API}/tags/${tags[0].id}`)
        .set(auth('admin'))
        .expect(204);
      const article = await ctx
        .http()
        .get(`${API}/articles/${articleId}`)
        .set(auth('writer'))
        .expect(200);
      expect(
        (article.body as { tags: TagBody[] }).tags.map((t) => t.slug),
      ).not.toContain('python');
    });
  });
});
