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

const MISSING = '00000000-0000-4000-8000-000000000000';

interface SavedPage {
  data: { id: string; author: { name: string }; bodyHtml?: string }[];
  meta: { page: number; limit: number; total: number; totalPages: number };
}

/** Saved stories (docs/04 §4). */
describe('Bookmarks (e2e)', () => {
  let ctx: TestContext;
  const tokens: Record<string, string> = {};
  const articles: Record<string, string> = {};

  const auth = (who: string) => ({ Authorization: `Bearer ${tokens[who]}` });
  const save = (id: string, who = 'reader') =>
    ctx.http().post(`${API}/articles/${id}/bookmark`).set(auth(who));
  const unsave = (id: string, who = 'reader') =>
    ctx.http().delete(`${API}/articles/${id}/bookmark`).set(auth(who));
  const list = async (who = 'reader', query = '') =>
    (
      await ctx
        .http()
        .get(`${API}/me/bookmarks${query}`)
        .set(auth(who))
        .expect(200)
    ).body as SavedPage;
  const savedIds = async (who = 'reader') =>
    (await list(who)).data.map((a) => a.id);
  const savedByMe = async (who?: string) => {
    const req = ctx.http().get(`${API}/articles/slug/first`);
    if (who) void req.set(auth(who));
    return ((await req.expect(200)).body as { savedByMe: boolean }).savedByMe;
  };

  beforeAll(async () => {
    ctx = await createTestApp();
    const ids: Record<string, string> = {};
    for (const [key, role] of [
      ['admin', Role.ADMIN],
      ['editor', Role.EDITOR],
      ['writer', Role.WRITER],
      ['reader', Role.READER],
      ['reader2', Role.READER],
    ] as const) {
      const email = `${key}@sonder.test`;
      ids[key] = await insertUser(ctx.dataSource, { email, role });
      tokens[key] = (await login(ctx, email)).accessToken;
    }
    const categoryId = await insertCategory(ctx.dataSource, {
      name: 'Technology',
      slug: 'tech',
    });
    for (const slug of ['first', 'second', 'third']) {
      articles[slug] = await insertArticle(ctx.dataSource, {
        authorId: ids.writer,
        title: slug,
        slug,
        categoryId,
        status: ArticleStatus.PUBLISHED,
      });
    }
    for (const status of [
      ArticleStatus.DRAFT,
      ArticleStatus.UNDER_REVIEW,
      ArticleStatus.APPROVED,
    ]) {
      articles[status] = await insertArticle(ctx.dataSource, {
        authorId: ids.writer,
        title: status,
        categoryId,
        status,
      });
    }
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  beforeEach(() => ctx.dataSource.query('DELETE FROM article_bookmarks'));

  it('requires login for every route', async () => {
    const url = `${API}/articles/${articles.first}/bookmark`;
    const res = await ctx.http().post(url).expect(401);
    expectErrorShape(res.body, 401);
    await ctx.http().delete(url).expect(401);
    await ctx.http().get(`${API}/me/bookmarks`).expect(401);
  });

  it.each(['reader', 'writer', 'editor', 'admin'])(
    'lets a %s save and remove a story',
    async (who) => {
      await save(articles.first, who).expect(204);
      expect(await savedIds(who)).toEqual([articles.first]);
      await unsave(articles.first, who).expect(204);
      expect(await savedIds(who)).toEqual([]);
    },
  );

  it('is idempotent, also for concurrent requests', async () => {
    await Promise.all(
      Array.from({ length: 5 }, () => save(articles.first).expect(204)),
    );
    expect((await list()).meta.total).toBe(1);
    await unsave(articles.first).expect(204);
    await unsave(articles.first).expect(204);
    expect((await list()).meta.total).toBe(0);
  });

  it('saves only published stories (404 otherwise, even for the author)', async () => {
    for (const status of ['DRAFT', 'UNDER_REVIEW', 'APPROVED']) {
      const res = await save(articles[status], 'writer').expect(404);
      expectErrorShape(res.body, 404, 'NOT_FOUND');
    }
    await save(MISSING).expect(404);
    await save('not-a-uuid').expect(404);
  });

  it('keeps each list private to its owner', async () => {
    await save(articles.first, 'reader').expect(204);
    await save(articles.second, 'reader2').expect(204);
    expect(await savedIds('reader')).toEqual([articles.first]);
    expect(await savedIds('admin')).toEqual([]);
    await unsave(articles.first, 'reader2').expect(204);
    expect(await savedIds('reader')).toEqual([articles.first]);
  });

  it('lists last saved first, paginated, without the body', async () => {
    for (const slug of ['second', 'first', 'third']) {
      await save(articles[slug]).expect(204);
    }
    const p1 = await list('reader', '?page=1&limit=2');
    expect(p1.data.map((a) => a.id)).toEqual([articles.third, articles.first]);
    expect(p1.meta).toEqual({ page: 1, limit: 2, total: 3, totalPages: 2 });
    expect(p1.data[0].author.name).toBe('writer');
    expect(p1.data[0].bodyHtml).toBeUndefined();
    const p2 = await list('reader', '?page=2&limit=2');
    expect(p2.data.map((a) => a.id)).toEqual([articles.second]);
    await ctx
      .http()
      .get(`${API}/me/bookmarks?limit=51`)
      .set(auth('reader'))
      .expect(400);
  });

  it('reports savedByMe for the caller only', async () => {
    await save(articles.first).expect(204);
    expect(await savedByMe('reader')).toBe(true);
    expect(await savedByMe('reader2')).toBe(false);
    expect(await savedByMe()).toBe(false);
  });

  it('drops deleted stories from the list but still lets them be removed', async () => {
    await save(articles.third).expect(204);
    await ctx
      .http()
      .delete(`${API}/articles/${articles.third}`)
      .set(auth('admin'))
      .expect(204);
    expect((await list()).meta.total).toBe(0);
    await save(articles.third).expect(404);
    await unsave(articles.third).expect(204);
    const rows: unknown[] = await ctx.dataSource.query(
      'SELECT 1 FROM article_bookmarks',
    );
    expect(rows).toHaveLength(0);
  });

  it('leaves likes and the edit date alone', async () => {
    const read = (): Promise<unknown> =>
      ctx.dataSource.query(
        'SELECT like_count, updated_at FROM articles WHERE id = $1',
        [articles.first],
      );
    const before = await read();
    await save(articles.first).expect(204);
    expect(await read()).toEqual(before);
  });
});
