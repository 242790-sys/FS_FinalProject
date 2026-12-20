import { createServer, Server } from 'http';
import { AddressInfo } from 'net';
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

/** Optional AI summaries for editors (docs/06 §10), against a fake AI service. */
describe('AI summaries (e2e)', () => {
  let ctx: TestContext;
  let server: Server;
  let aiStatus = 200;
  let asked: { path?: string; title: string; text: string }[] = [];
  const ids: Record<string, string> = {};
  const tokens: Record<string, string> = {};
  let categoryId: string;

  beforeAll(async () => {
    server = createServer((req, res) => {
      let raw = '';
      req.on('data', (c: Buffer) => (raw += c.toString()));
      req.on('end', () => {
        asked.push({
          path: req.url,
          ...(JSON.parse(raw) as { title: string; text: string }),
        });
        res.writeHead(aiStatus, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            summary: `Summary ${asked.length}`,
            key_points: ['One', 'Two'],
            model: 'fake-model',
            truncated: false,
          }),
        );
      });
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    ctx = await createTestApp({
      AI_SERVICE_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
      AI_SUMMARY_USER_DAILY_LIMIT: '2',
      AI_SUMMARY_DAILY_LIMIT: '3',
    });
    for (const [key, role] of [
      ['admin', Role.ADMIN],
      ['editor', Role.EDITOR],
      ['editor2', Role.EDITOR],
      ['writer', Role.WRITER],
      ['reader', Role.READER],
    ] as const) {
      const email = `${key}@sonder.test`;
      ids[key] = await insertUser(ctx.dataSource, { email, role });
      tokens[key] = (await login(ctx, email)).accessToken;
    }
    categoryId = await insertCategory(ctx.dataSource, {
      name: 'Technology',
      slug: 'tech',
    });
  });

  afterAll(async () => {
    delete process.env.AI_SUMMARY_USER_DAILY_LIMIT;
    delete process.env.AI_SUMMARY_DAILY_LIMIT;
    await ctx?.app.close();
    server.closeAllConnections();
    await new Promise<void>((r) => server.close(() => r()));
  });

  beforeEach(async () => {
    aiStatus = 200;
    asked = [];
    await ctx.dataSource.query('DELETE FROM ai_summaries');
  });

  const story = async (
    status = ArticleStatus.UNDER_REVIEW,
    text = 'The harbour plan was approved.',
    author = 'writer',
  ) => {
    const id = await insertArticle(ctx.dataSource, {
      authorId: ids[author],
      title: 'Harbour',
      status,
      categoryId,
    });
    await ctx.dataSource.query(
      'UPDATE articles SET body_text = $2 WHERE id = $1',
      [id, text],
    );
    return id;
  };
  const call = (method: 'get' | 'post', id: string, who = 'editor') =>
    ctx
      .http()
      [method](`${API}/articles/${id}/ai/summary`)
      .set({ Authorization: `Bearer ${tokens[who]}` });

  it('writes a summary once, stores it and reuses it for every editor', async () => {
    const id = await story();
    expect((await call('get', id).expect(200)).body).toEqual({ summary: null });

    const first = (await call('post', id).expect(200)).body as object;
    expect(first).toEqual({
      summary: 'Summary 1',
      keyPoints: ['One', 'Two'],
      model: 'fake-model',
      truncated: false,
      outdated: false,
      createdAt: expect.any(String) as string,
    });
    expect(asked).toEqual([
      {
        path: '/summarise',
        title: 'Harbour',
        text: 'The harbour plan was approved.',
      },
    ]);

    expect((await call('post', id, 'editor2').expect(200)).body).toEqual(first);
    expect((await call('get', id, 'admin').expect(200)).body).toEqual({
      summary: first,
    });
    expect(asked).toHaveLength(1);
  });

  it('marks the summary outdated after an edit and then writes a new one', async () => {
    const id = await story();
    await call('post', id).expect(200);
    await ctx.dataSource.query(
      `UPDATE articles SET body_text = 'New text.' WHERE id = $1`,
      [id],
    );
    expect((await call('get', id).expect(200)).body).toMatchObject({
      summary: { summary: 'Summary 1', outdated: true },
    });
    expect((await call('post', id).expect(200)).body).toMatchObject({
      summary: 'Summary 2',
      outdated: false,
    });
  });

  it('is for editors and admins only', async () => {
    const id = await story();
    for (const method of ['get', 'post'] as const) {
      expectErrorShape((await call(method, id, 'writer')).body, 403);
      expectErrorShape((await call(method, id, 'reader')).body, 403);
      await ctx.http()[method](`${API}/articles/${id}/ai/summary`).expect(401);
    }
    expect(asked).toHaveLength(0);
  });

  it('never sends a draft: hidden from editors, refused for its author and admins', async () => {
    const draft = await story(ArticleStatus.DRAFT);
    await call('get', draft).expect(404);
    await call('post', draft).expect(404);
    const res = await call('post', draft, 'admin').expect(409);
    expectErrorShape(res.body, 409, 'ARTICLE_IS_DRAFT');
    const own = await story(ArticleStatus.DRAFT, 'Mine.', 'editor');
    await call('post', own).expect(409);
    expect(asked).toHaveLength(0);
  });

  it('refuses a story without text', async () => {
    const id = await story(ArticleStatus.UNDER_REVIEW, '  ');
    const res = await call('post', id).expect(422);
    expectErrorShape(res.body, 422, 'AI_NEEDS_CONTENT');
    expect(asked).toHaveLength(0);
  });

  it('stops at the per-editor and then the site-wide daily limit', async () => {
    const stories = await Promise.all([story(), story(), story(), story()]);
    await call('post', stories[0]).expect(200);
    await call('post', stories[1]).expect(200);
    const mine = await call('post', stories[2]).expect(429);
    expectErrorShape(mine.body, 429, 'AI_SUMMARY_LIMIT');
    // A stored summary costs nothing, so it still opens.
    await call('post', stories[0]).expect(200);

    await call('post', stories[2], 'editor2').expect(200);
    const all = await call('post', stories[3], 'editor2').expect(429);
    expectErrorShape(all.body, 429, 'AI_SUMMARY_LIMIT');
    expect(asked).toHaveLength(3);

    await ctx.dataSource.query(
      `UPDATE ai_summaries SET created_at = now() - interval '25 hours'`,
    );
    await call('post', stories[3]).expect(200);
  });

  it('keeps the daily limits when many requests arrive at the same moment', async () => {
    const stories = await Promise.all(Array.from({ length: 8 }, () => story()));
    const mine = await Promise.all(stories.map((id) => call('post', id)));
    expect(mine.filter((r) => r.status === 200)).toHaveLength(2);
    expect(asked).toHaveLength(2);

    const rest = await Promise.all(
      stories.map((id, i) => call('post', id, i % 2 ? 'editor2' : 'admin')),
    );
    // Stories summarised above are free; only one new summary is left for the whole site.
    expect(rest.filter((r) => r.status === 429).length).toBeGreaterThan(0);
    expect(asked).toHaveLength(3);
  });

  it('limits attempts per minute, including failed ones', async () => {
    const previous = process.env.THROTTLE_SUMMARY_LIMIT;
    process.env.THROTTLE_SUMMARY_LIMIT = '2';
    try {
      aiStatus = 503;
      const email = 'clicker@sonder.test';
      await insertUser(ctx.dataSource, { email, role: Role.EDITOR });
      tokens.clicker = (await login(ctx, email)).accessToken;
      const id = await story();
      await call('post', id, 'clicker').expect(503);
      await call('post', id, 'clicker').expect(503);
      expectErrorShape(
        (await call('post', id, 'clicker').expect(429)).body,
        429,
        'TOO_MANY_REQUESTS',
      );
    } finally {
      process.env.THROTTLE_SUMMARY_LIMIT = previous;
    }
  });

  it.each([
    [429, 429, 'AI_SUMMARY_LIMIT'],
    [503, 503, 'AI_SUMMARY_UNAVAILABLE'],
    [502, 503, 'AI_SUMMARY_UNAVAILABLE'],
  ])(
    'AI service %i → %i %s, and the review still works',
    async (from, to, code) => {
      aiStatus = from;
      const id = await story();
      const res = await call('post', id).expect(to);
      expectErrorShape(res.body, to, code);
      expect((res.body as { message: string }).message).toMatch(/as usual/);
      await ctx
        .http()
        .post(`${API}/articles/${id}/review`)
        .set({ Authorization: `Bearer ${tokens.editor}` })
        .send({ decision: 'APPROVED' })
        .expect(200);
    },
  );
});
