import { createServer, IncomingMessage, Server, ServerResponse } from 'http';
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
  LoginResult,
  TestContext,
} from './utils/test-app';

/**
 * M6 (docs/04 §10, docs/06): suggestions, acceptance, latest-for-editors, related articles
 * with fallback, metrics, reindex on publish and /health, against an in-process fake AI
 * service (a tiny node http server on a random port).
 */

type Mode = 'ok' | 'fail' | 'slow';

interface FakeRequest {
  method: string;
  path: string;
  token: string | undefined;
  body: Record<string, unknown>;
}

class FakeAi {
  mode: Mode = 'ok';
  related: { article_id: string; score: number }[] = [];
  readonly requests: FakeRequest[] = [];
  private server!: Server;
  url = '';

  async start(): Promise<void> {
    this.server = createServer((req, res) => this.handle(req, res));
    await new Promise<void>((r) => this.server.listen(0, '127.0.0.1', r));
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  async stop(): Promise<void> {
    this.server.closeAllConnections();
    await new Promise<void>((r) => this.server.close(() => r()));
  }

  of(path: string): FakeRequest[] {
    return this.requests.filter((r) => r.path === path);
  }

  private handle(req: IncomingMessage, res: ServerResponse): void {
    let raw = '';
    req.on('data', (c: Buffer) => (raw += c.toString()));
    req.on('end', () => {
      const body = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
      this.requests.push({
        method: req.method ?? '',
        path: req.url ?? '',
        token: req.headers['x-internal-token'] as string | undefined,
        body,
      });
      const send = (status: number, payload: unknown) => {
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(payload));
      };
      if (this.mode === 'fail') return send(500, { detail: 'boom' });
      const respond = () => {
        switch (req.url) {
          case '/health':
            return send(200, { status: 'ok', model_version: 'fake-1' });
          case '/classify':
            return send(200, {
              model_version: 'fake-1',
              category: { label: 'tech', confidence: 0.87 },
              alternatives: [
                { label: 'business', confidence: 0.07 },
                { label: 'health', confidence: 0.03 },
              ],
              tags: [
                'Artificial Intelligence',
                'Healthcare',
                'Machine Learning',
              ],
            });
          case '/related':
            return send(200, { items: this.related });
          case '/reindex':
            return send(200, {
              indexed: (body.articles as unknown[] | undefined)?.length ?? 0,
            });
          default:
            return send(404, { detail: 'not found' });
        }
      };
      if (this.mode === 'slow') setTimeout(respond, 1500);
      else respond();
    });
  }
}

interface SuggestBody {
  id: string;
  articleId: string;
  modelVersion: string;
  category: {
    label: string;
    categoryId: string | null;
    name: string | null;
    confidence: number;
  } | null;
  alternatives: {
    label: string;
    categoryId: string | null;
    name: string | null;
    confidence: number;
  }[];
  tags: string[];
  related?: { id: string; title: string; slug: string; score: number }[];
  lowConfidence: boolean;
  acceptedCategory: boolean | null;
  acceptedTags: string[] | null;
}

interface RelatedBody {
  items: { id: string; status: string }[];
  source: 'ai' | 'fallback';
}

interface RateBlock {
  numerator: number;
  denominator: number;
  rate: number | null;
}

interface MetricsBody {
  modelVersion: string | null;
  aiStatus: string;
  suggestions: number;
  categoryAcceptance: RateBlock;
  tagAcceptance: RateBlock;
  agreement: RateBlock;
  byLabel: { label: string; suggestions: number }[];
}

const LONG_BODY = `<p>${'Hospitals use machine learning to read scans. '.repeat(30).trim()}</p>`;

describe('AI suggestions, related articles and metrics (e2e)', () => {
  const fake = new FakeAi();
  let ctx: TestContext;
  const ids: Record<string, string> = {};
  const sessions: Record<string, LoginResult> = {};
  let techId: string;
  let bizId: string;

  beforeAll(async () => {
    await fake.start();
    ctx = await createTestApp({
      AI_SERVICE_URL: fake.url,
      AI_TIMEOUT_MS: '500',
      AI_SERVICE_TOKEN: 'e2e-fake-token',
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
      });
      sessions[key] = await login(ctx, `${key}@sonder.test`);
    }
    techId = await insertCategory(ctx.dataSource, {
      name: 'Technology',
      slug: 'tech',
      aiLabel: 'tech',
    });
    bizId = await insertCategory(ctx.dataSource, {
      name: 'Business',
      slug: 'business',
      aiLabel: 'business',
    });
  });

  afterAll(async () => {
    await ctx?.app.close();
    await fake.stop();
  });

  beforeEach(() => {
    fake.mode = 'ok';
    fake.related = [];
  });

  const auth = (key: string) => ({
    Authorization: `Bearer ${sessions[key].accessToken}`,
  });

  const createDraft = async (who = 'writer', title = 'AI in hospitals') => {
    const res = await ctx
      .http()
      .post(`${API}/articles`)
      .set(auth(who))
      .send({ title, bodyHtml: LONG_BODY, categoryId: techId, tags: ['ai'] })
      .expect(201);
    return (res.body as { id: string }).id;
  };

  const suggest = (id: string, who = 'writer') =>
    ctx.http().post(`${API}/articles/${id}/ai/suggest`).set(auth(who)).send();

  const published = async (
    title: string,
    opts: { categoryId?: string; tags?: string[]; daysAgo?: number } = {},
  ) => {
    const id = await insertArticle(ctx.dataSource, {
      authorId: ids.writer2,
      title,
      status: ArticleStatus.PUBLISHED,
      categoryId: opts.categoryId ?? bizId,
      slug: title.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      publishedAt: new Date(Date.now() - (opts.daysAgo ?? 1) * 86_400_000),
    });
    for (const slug of opts.tags ?? []) {
      await ctx.dataSource.query(
        `INSERT INTO tags (name, slug) VALUES ($1, $1) ON CONFLICT (slug) DO NOTHING`,
        [slug],
      );
      await ctx.dataSource.query(
        `INSERT INTO article_tags (article_id, tag_id) SELECT $1, id FROM tags WHERE slug = $2`,
        [id, slug],
      );
    }
    return id;
  };

  const waitFor = async (check: () => boolean, ms = 3000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (check()) return true;
      await new Promise((r) => setTimeout(r, 50));
    }
    return check();
  };

  describe('POST /articles/:id/ai/suggest', () => {
    it('classifies, stores and returns the docs/04 §10 shape with related articles', async () => {
      const relatedId = await published('Scans and software');
      const draftId = await createDraft();
      fake.related = [
        { article_id: draftId, score: 0.99 }, // self: never returned
        { article_id: relatedId, score: 0.41 },
      ];
      const res = await suggest(draftId).expect(200);
      const body = res.body as SuggestBody;
      expect(body).toEqual(
        expect.objectContaining({
          id: expect.any(String),
          modelVersion: 'fake-1',
          category: {
            label: 'tech',
            categoryId: techId,
            name: 'Technology',
            confidence: 0.87,
          },
          tags: ['artificial-intelligence', 'healthcare', 'machine-learning'],
          lowConfidence: false,
          related: [
            {
              id: relatedId,
              title: 'Scans and software',
              slug: 'scans-and-software',
              score: 0.41,
            },
          ],
        }),
      );
      expect(body.alternatives).toEqual([
        {
          label: 'business',
          categoryId: bizId,
          name: 'Business',
          confidence: 0.07,
        },
        { label: 'health', categoryId: null, name: null, confidence: 0.03 },
      ]);

      const classify = fake.of('/classify').pop();
      expect(classify?.token).toBe('e2e-fake-token');
      expect(classify?.body.title).toBe('AI in hospitals');
      expect(String(classify?.body.text)).toMatch(/^Hospitals use machine/);

      const rows: { requested_by: string; suggested_category: string }[] =
        await ctx.dataSource.query(
          'SELECT requested_by, suggested_category FROM ai_suggestions WHERE id = $1',
          [body.id],
        );
      expect(rows).toEqual([
        { requested_by: ids.writer, suggested_category: 'tech' },
      ]);
    });

    it('is author-only: another writer 404, editor/reader 403 (role), admin 403 NOT_ARTICLE_AUTHOR', async () => {
      const draftId = await createDraft();
      expectErrorShape(
        (await suggest(draftId, 'writer2').expect(404)).body,
        404,
      );
      expectErrorShape(
        (await suggest(draftId, 'editor').expect(403)).body,
        403,
      );
      expectErrorShape(
        (await suggest(draftId, 'reader').expect(403)).body,
        403,
      );
      expectErrorShape(
        (await suggest(draftId, 'admin').expect(403)).body,
        403,
        'NOT_ARTICLE_AUTHOR',
      );
      await ctx
        .http()
        .post(`${API}/articles/${draftId}/ai/suggest`)
        .expect(401);
    });

    it('AI down → 503 AI_UNAVAILABLE with a calm message; the submit still succeeds', async () => {
      const draftId = await createDraft();
      // An earlier suggestion (AI up) gets final_category_label at submit.
      const earlier = (await suggest(draftId).expect(200)).body as SuggestBody;

      fake.mode = 'fail';
      const res = await suggest(draftId).expect(503);
      expectErrorShape(res.body, 503, 'AI_UNAVAILABLE');
      expect((res.body as { message: string }).message).toMatch(
        /keep writing/i,
      );

      const submit = await ctx
        .http()
        .post(`${API}/articles/${draftId}/submit`)
        .set(auth('writer'))
        .send()
        .expect(200);
      expect((submit.body as { status: string }).status).toBe('UNDER_REVIEW');

      const rows: { id: string; final_category_label: string | null }[] =
        await ctx.dataSource.query(
          'SELECT id, final_category_label FROM ai_suggestions WHERE article_id = $1',
          [draftId],
        );
      expect(rows).toEqual([{ id: earlier.id, final_category_label: 'tech' }]);
    });

    it('AI timeout → 503 AI_UNAVAILABLE', async () => {
      const draftId = await createDraft();
      fake.mode = 'slow';
      const res = await suggest(draftId).expect(503);
      expectErrorShape(res.body, 503, 'AI_UNAVAILABLE');
    });

    it('submit with the AI up stores a submit-time suggestion with the final label', async () => {
      const draftId = await createDraft();
      await ctx
        .http()
        .post(`${API}/articles/${draftId}/submit`)
        .set(auth('writer'))
        .send()
        .expect(200);
      const rows: {
        requested_by: string;
        suggested_category: string;
        final_category_label: string;
      }[] = await ctx.dataSource.query(
        'SELECT requested_by, suggested_category, final_category_label FROM ai_suggestions WHERE article_id = $1',
        [draftId],
      );
      expect(rows).toEqual([
        {
          requested_by: ids.writer,
          suggested_category: 'tech',
          final_category_label: 'tech',
        },
      ]);
    });

    it('locked statuses are 409 ARTICLE_LOCKED', async () => {
      const id = await insertArticle(ctx.dataSource, {
        authorId: ids.writer,
        title: 'In review',
        status: ArticleStatus.UNDER_REVIEW,
        categoryId: techId,
      });
      expectErrorShape(
        (await suggest(id).expect(409)).body,
        409,
        'ARTICLE_LOCKED',
      );
    });
  });

  describe('PATCH /ai/suggestions/:id', () => {
    let suggestionId: string;

    beforeAll(async () => {
      fake.mode = 'ok';
      const draftId = await createDraft();
      suggestionId = ((await suggest(draftId).expect(200)).body as SuggestBody)
        .id;
    });

    const patch = (who: string, body: unknown) =>
      ctx
        .http()
        .patch(`${API}/ai/suggestions/${suggestionId}`)
        .set(auth(who))
        .send(body as object);

    it('the author records what they used (tags limited to the suggestion)', async () => {
      const res = await patch('writer', {
        acceptedCategory: true,
        acceptedTags: ['Healthcare', 'machine-learning', 'not-suggested'],
      }).expect(200);
      expect(res.body).toEqual(
        expect.objectContaining({
          id: suggestionId,
          acceptedCategory: true,
          acceptedTags: ['healthcare', 'machine-learning'],
        }),
      );
    });

    it('the acceptance is in the admin activity log against the article', async () => {
      const res = await ctx
        .http()
        .get(`${API}/admin/activity-logs?action=AI_SUGGESTION_ACCEPTED`)
        .set(auth('admin'))
        .expect(200);
      const rows = (
        res.body as {
          data: {
            actor: { id: string } | null;
            entityType: string;
            meta: Record<string, unknown>;
          }[];
        }
      ).data;
      const entry = rows.find((r) => r.meta.suggestionId === suggestionId);
      expect(entry).toBeDefined();
      expect(entry?.actor?.id).toBe(ids.writer);
      expect(entry?.entityType).toBe('ARTICLE');
      expect(entry?.meta).toMatchObject({
        category: 'tech',
        tags: ['healthcare', 'machine-learning'],
      });
    });

    it('others cannot: writer 404, editor/reader 403 (role), admin 403 NOT_ARTICLE_AUTHOR', async () => {
      const body = { acceptedCategory: false, acceptedTags: [] };
      expectErrorShape((await patch('writer2', body).expect(404)).body, 404);
      expectErrorShape((await patch('editor', body).expect(403)).body, 403);
      expectErrorShape((await patch('reader', body).expect(403)).body, 403);
      expectErrorShape(
        (await patch('admin', body).expect(403)).body,
        403,
        'NOT_ARTICLE_AUTHOR',
      );
    });

    it('validates the body and unknown ids', async () => {
      expectErrorShape(
        (await patch('writer', { acceptedTags: [] }).expect(400)).body,
        400,
        'VALIDATION_ERROR',
      );
      expectErrorShape(
        (
          await patch('writer', {
            acceptedCategory: true,
            acceptedTags: [],
            status: 'PUBLISHED',
          }).expect(400)
        ).body,
        400,
      );
      await ctx
        .http()
        .patch(`${API}/ai/suggestions/00000000-0000-4000-8000-000000000000`)
        .set(auth('writer'))
        .send({ acceptedCategory: true, acceptedTags: [] })
        .expect(404);
    });
  });

  describe('GET /articles/:id/ai/latest', () => {
    it('editors see the latest suggestion (no related) once submitted; drafts stay private', async () => {
      const draftId = await createDraft();
      await suggest(draftId).expect(200);
      // Draft: editor 404, author 200.
      await ctx
        .http()
        .get(`${API}/articles/${draftId}/ai/latest`)
        .set(auth('editor'))
        .expect(404);
      await ctx
        .http()
        .get(`${API}/articles/${draftId}/ai/latest`)
        .set(auth('writer'))
        .expect(200);

      await ctx
        .http()
        .post(`${API}/articles/${draftId}/submit`)
        .set(auth('writer'))
        .send()
        .expect(200);
      const res = await ctx
        .http()
        .get(`${API}/articles/${draftId}/ai/latest`)
        .set(auth('editor'))
        .expect(200);
      const body = res.body as SuggestBody;
      expect(body.category?.name).toBe('Technology');
      expect(body).not.toHaveProperty('related');
      await ctx
        .http()
        .get(`${API}/articles/${draftId}/ai/latest`)
        .set(auth('reader'))
        .expect(403);
      await ctx
        .http()
        .get(`${API}/articles/${draftId}/ai/latest`)
        .set(auth('writer2'))
        .expect(404);
    });

    it('404 when there is no suggestion', async () => {
      fake.mode = 'fail';
      const draftId = await createDraft();
      const res = await ctx
        .http()
        .get(`${API}/articles/${draftId}/ai/latest`)
        .set(auth('writer'))
        .expect(404);
      expectErrorShape(res.body, 404, 'NOT_FOUND');
    });
  });

  describe('GET /articles/:id/related', () => {
    let self: string;
    let twoTags: string;
    let oneTagNew: string;
    let sameCatOld: string;
    let unrelated: string;

    beforeAll(async () => {
      self = await published('Related self', {
        categoryId: techId,
        tags: ['rel-a', 'rel-b'],
        daysAgo: 1,
      });
      twoTags = await published('Two shared tags', {
        tags: ['rel-a', 'rel-b'],
        daysAgo: 30,
      });
      oneTagNew = await published('One shared tag', {
        tags: ['rel-a'],
        daysAgo: 2,
      });
      sameCatOld = await published('Same category only', {
        categoryId: techId,
        daysAgo: 300,
      });
      unrelated = await published('Unrelated', { daysAgo: 0 });
    });

    it('public; uses the AI order, published only', async () => {
      const draft = await createDraft();
      fake.related = [
        { article_id: unrelated, score: 0.6 },
        { article_id: draft, score: 0.5 },
        { article_id: twoTags, score: 0.4 },
      ];
      const res = await ctx
        .http()
        .get(`${API}/articles/${self}/related`)
        .expect(200);
      const body = res.body as RelatedBody;
      expect(body.source).toBe('ai');
      expect(body.items.map((i) => i.id)).toEqual([unrelated, twoTags]);
      expect(fake.of('/related').pop()?.body).toEqual(
        expect.objectContaining({ article_id: self, k: 4 }),
      );
    });

    it('falls back to shared tags, then same category, newest first when the AI returns 500', async () => {
      fake.mode = 'fail';
      const res = await ctx
        .http()
        .get(`${API}/articles/${self}/related`)
        .expect(200);
      const body = res.body as RelatedBody;
      expect(body.source).toBe('fallback');
      const order = body.items.map((i) => i.id);
      expect(order.slice(0, 3)).toEqual([twoTags, oneTagNew, sameCatOld]);
      expect(order).not.toContain(self);
      expect(order).not.toContain(unrelated);
      expect(order.length).toBeLessThanOrEqual(4);
    });

    it('falls back when the AI returns nothing', async () => {
      fake.related = [];
      const res = await ctx
        .http()
        .get(`${API}/articles/${self}/related`)
        .expect(200);
      expect((res.body as RelatedBody).source).toBe('fallback');
    });

    it('404 for drafts and unknown ids', async () => {
      const draft = await createDraft();
      await ctx.http().get(`${API}/articles/${draft}/related`).expect(404);
      await ctx.http().get(`${API}/articles/not-a-uuid/related`).expect(404);
    });
  });

  describe('reindex and health', () => {
    it('publishing upserts the article into the AI index (post-commit, fire-and-forget)', async () => {
      const draftId = await createDraft('writer', 'Index me after publish');
      await ctx
        .http()
        .post(`${API}/articles/${draftId}/submit`)
        .set(auth('writer'))
        .send()
        .expect(200);
      await ctx
        .http()
        .post(`${API}/articles/${draftId}/review`)
        .set(auth('editor'))
        .send({ decision: 'APPROVED', publish: true })
        .expect(200);
      const seen = await waitFor(() =>
        fake
          .of('/reindex')
          .some(
            (r) =>
              r.body.full === false &&
              (r.body.articles as { id: string }[]).some(
                (a) => a.id === draftId,
              ),
          ),
      );
      expect(seen).toBe(true);
    });

    it('publish still succeeds when the reindex fails', async () => {
      const draftId = await createDraft('writer', 'Publish while AI is down');
      await ctx
        .http()
        .post(`${API}/articles/${draftId}/submit`)
        .set(auth('writer'))
        .send()
        .expect(200);
      fake.mode = 'fail';
      const res = await ctx
        .http()
        .post(`${API}/articles/${draftId}/review`)
        .set(auth('editor'))
        .send({ decision: 'APPROVED', publish: true })
        .expect(200);
      expect((res.body as { status: string }).status).toBe('PUBLISHED');
    });

    it('/health reports ai up / down', async () => {
      const up = await ctx.http().get(`${API}/health`).expect(200);
      expect(up.body).toEqual({ status: 'ok', db: 'up', ai: 'up' });
      fake.mode = 'fail';
      const down = await ctx.http().get(`${API}/health`).expect(200);
      expect(down.body).toEqual({ status: 'ok', db: 'up', ai: 'down' });
    });
  });

  describe('GET /admin/ai/metrics', () => {
    it('admin only', async () => {
      for (const who of ['editor', 'writer', 'reader']) {
        expectErrorShape(
          (
            await ctx
              .http()
              .get(`${API}/admin/ai/metrics`)
              .set(auth(who))
              .expect(403)
          ).body,
          403,
        );
      }
      await ctx.http().get(`${API}/admin/ai/metrics`).expect(401);
    });

    it('reports counts, acceptance and agreement matching the rows', async () => {
      const [expected] = await ctx.dataSource.query<
        {
          total: number;
          accepted: number;
          decided: number;
          compared: number;
          agreed: number;
        }[]
      >(
        `SELECT count(*)::int AS total,
                count(*) FILTER (WHERE accepted_category)::int AS accepted,
                count(accepted_category)::int AS decided,
                count(final_category_label)::int AS compared,
                count(*) FILTER (WHERE final_category_label = suggested_category)::int AS agreed
           FROM ai_suggestions`,
      );
      const res = await ctx
        .http()
        .get(`${API}/admin/ai/metrics`)
        .set(auth('admin'))
        .expect(200);
      const m = res.body as MetricsBody;
      expect(m.modelVersion).toBe('fake-1');
      expect(m.suggestions).toBe(expected.total);
      expect(m.suggestions).toBeGreaterThan(0);
      expect(m.categoryAcceptance).toEqual(
        expect.objectContaining({
          numerator: expected.accepted,
          denominator: expected.decided,
        }),
      );
      expect(m.agreement).toEqual(
        expect.objectContaining({
          numerator: expected.agreed,
          denominator: expected.compared,
        }),
      );
      // The PATCH above accepted 2 of 3 suggested tags.
      expect(m.tagAcceptance).toEqual({
        numerator: 2,
        denominator: 3,
        rate: 0.667,
      });
      expect(m.byLabel.map((l) => l.label)).toContain('tech');

      fake.mode = 'fail';
      const down = await ctx
        .http()
        .get(`${API}/admin/ai/metrics`)
        .set(auth('admin'))
        .expect(200);
      expect((down.body as MetricsBody).modelVersion).toBeNull();
    });
  });
});
