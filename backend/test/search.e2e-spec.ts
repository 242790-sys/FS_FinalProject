import { ArticleStatus } from '../src/common/enums/article-status.enum';
import { Role } from '../src/common/enums/role.enum';
import {
  API,
  createTestApp,
  expectErrorShape,
  insertArticle,
  insertCategory,
  insertUser,
  TestContext,
} from './utils/test-app';

interface Item {
  id: string;
  slug: string;
  title: string;
  status: string;
  headline?: string | null;
}
interface ListBody {
  data: Item[];
  meta: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    query?: string;
  };
}
interface Facets {
  categories: { slug: string; name: string; count: number }[];
  tags: { slug: string; name: string; count: number }[];
  authors: { id: string; name: string; count: number }[];
}

const DAY = 86_400_000;
const daysAgo = (n: number) => new Date(Date.now() - n * DAY);
const isoDay = (d: Date) => d.toISOString().slice(0, 10);

describe('Search & discovery (e2e)', () => {
  let ctx: TestContext;
  const w: Record<'alice' | 'bob' | 'carol' | 'drafty' | 'gone', string> = {
    alice: '',
    bob: '',
    carol: '',
    drafty: '',
    gone: '',
  };

  async function tag(articleId: string, ...slugs: string[]): Promise<void> {
    for (const slug of slugs) {
      await ctx.dataSource.query(
        `INSERT INTO tags (name, slug) VALUES ($1, $2) ON CONFLICT (slug) DO NOTHING`,
        [slug[0].toUpperCase() + slug.slice(1), slug],
      );
      await ctx.dataSource.query(
        `INSERT INTO article_tags (article_id, tag_id) SELECT $1, id FROM tags WHERE slug = $2`,
        [articleId, slug],
      );
    }
  }

  beforeAll(async () => {
    ctx = await createTestApp();
    const ds = ctx.dataSource;
    const politics = await insertCategory(ds, {
      name: 'Politics',
      slug: 'politics',
    });
    const sport = await insertCategory(ds, { name: 'Sport', slug: 'sport' });
    const tech = await insertCategory(ds, { name: 'Tech', slug: 'tech' });

    w.alice = await insertUser(ds, {
      email: 'alice@sonder.test',
      role: Role.WRITER,
      name: 'Alice Writer',
    });
    w.bob = await insertUser(ds, {
      email: 'bob@sonder.test',
      role: Role.WRITER,
      name: 'Bob Runner',
    });
    w.carol = await insertUser(ds, {
      email: 'carol@sonder.test',
      role: Role.WRITER,
      name: 'Carol Notes',
    });
    w.drafty = await insertUser(ds, {
      email: 'alan@sonder.test',
      role: Role.WRITER,
      name: 'Alan Draft',
    });
    w.gone = await insertUser(ds, {
      email: 'gone@sonder.test',
      role: Role.WRITER,
      name: 'Gone Writer',
      isActive: false,
    });

    const pub = ArticleStatus.PUBLISHED;
    const a1 = await insertArticle(ds, {
      authorId: w.alice,
      title: 'Climate policy deal reached',
      status: pub,
      categoryId: politics,
      slug: 'climate-deal',
      bodyText:
        'Negotiators reached a climate agreement after running talks late into the night. Coal subsidies will end.',
      publishedAt: daysAgo(10),
      viewCount: 10,
    });
    await tag(a1, 'climate', 'energy');
    const a2 = await insertArticle(ds, {
      authorId: w.bob,
      title: 'Shoes for the long road',
      status: pub,
      categoryId: sport,
      slug: 'shoes-review',
      bodyText:
        'We tested ten running shoes for marathon runners. The climate on race day matters too.',
      publishedAt: daysAgo(5),
      viewCount: 900,
    });
    await tag(a2, 'running');
    const a3 = await insertArticle(ds, {
      authorId: w.alice,
      title: 'Solar boom',
      status: pub,
      categoryId: tech,
      slug: 'solar-boom',
      bodyText:
        'Solar panels and battery storage make clean energy cheaper. Climate goals depend on it.',
      publishedAt: daysAgo(2),
    });
    await tag(a3, 'energy', 'solar');
    const a4 = await insertArticle(ds, {
      authorId: w.bob,
      title: 'Coal plants closing',
      status: pub,
      categoryId: politics,
      slug: 'coal-plants',
      bodyText:
        'Old coal plants are closing across the region as energy policy shifts.',
      publishedAt: daysAgo(20),
    });
    await tag(a4, 'energy', 'climate', 'coal');
    await insertArticle(ds, {
      authorId: w.carol,
      title: 'Glacier notes',
      status: pub,
      categoryId: tech,
      slug: 'glacier-notes',
      bodyText: 'He said «hello» to the glacier researchers on the ice.',
      publishedAt: daysAgo(1),
    });

    // Never visible: drafts and other unpublished states, and a soft-deleted article.
    const draft = await insertArticle(ds, {
      authorId: w.drafty,
      title: 'Climate secret draft',
      status: ArticleStatus.DRAFT,
      categoryId: politics,
      bodyText: 'A secret climate plan about energy.',
    });
    await tag(draft, 'climate');
    await insertArticle(ds, {
      authorId: w.drafty,
      title: 'Climate secret under review',
      status: ArticleStatus.UNDER_REVIEW,
      categoryId: politics,
      bodyText: 'Another secret climate plan.',
    });
    const deleted = await insertArticle(ds, {
      authorId: w.drafty,
      title: 'Deleted climate secret',
      status: pub,
      categoryId: politics,
      slug: 'deleted-climate',
      bodyText: 'This secret climate article was removed.',
      publishedAt: daysAgo(3),
    });
    await ds.query('UPDATE articles SET deleted_at = now() WHERE id = $1', [
      deleted,
    ]);
  });

  afterAll(async () => {
    await ctx?.app.close();
  });

  const list = async (qs: string): Promise<ListBody> => {
    const res = await ctx.http().get(`${API}/articles?${qs}`).expect(200);
    return res.body as ListBody;
  };
  const slugs = async (qs: string): Promise<string[]> =>
    (await list(qs)).data.map((a) => a.slug);
  const sortedSlugs = async (qs: string): Promise<string[]> =>
    (await slugs(qs)).sort();

  describe('full-text search', () => {
    it('matches stemmed words', async () => {
      expect(await sortedSlugs('q=runs')).toEqual([
        'climate-deal',
        'shoes-review',
      ]);
    });

    it('supports web-search syntax: phrases, exclusion and or', async () => {
      expect(await slugs(`q=${encodeURIComponent('"clean energy"')}`)).toEqual([
        'solar-boom',
      ]);
      expect(
        await sortedSlugs(`q=${encodeURIComponent('climate -solar')}`),
      ).toEqual(['climate-deal', 'shoes-review']);
      expect(
        await sortedSlugs(`q=${encodeURIComponent('solar or marathon')}`),
      ).toEqual(['shoes-review', 'solar-boom']);
    });

    it('orders by relevance by default with a query (title matches first)', async () => {
      const body = await list('q=climate');
      expect(body.meta.total).toBe(3);
      expect(body.data[0].slug).toBe('climate-deal');
      expect((await list('q=climate&sort=relevance')).data[0].slug).toBe(
        'climate-deal',
      );
      expect(await slugs('q=climate&sort=newest')).toEqual([
        'solar-boom',
        'shoes-review',
        'climate-deal',
      ]);
    });

    it('adds plain-text headlines and meta.query only when searching', async () => {
      const body = await list(`q=${encodeURIComponent('  Climate  ')}`);
      expect(body.meta.query).toBe('Climate');
      const deal = body.data.find((a) => a.slug === 'climate-deal');
      expect(deal?.headline).toMatch(/«climate»/i);
      expect(deal?.headline).not.toMatch(/<\/?\w+>/);

      const plain = await list('');
      expect(plain.meta).not.toHaveProperty('query');
      expect(plain.data[0]).not.toHaveProperty('headline');
    });

    it('keeps guillemets in the text from looking like markers', async () => {
      const body = await list('q=glacier');
      expect(body.data).toHaveLength(1);
      expect(body.data[0].headline).toContain('‹hello›');
      expect(body.data[0].headline).toContain('«glacier»');
      expect(body.data[0].headline).not.toContain('«hello»');
    });

    it('ignores an empty or blank q', async () => {
      const blank = await list('q=%20%20');
      expect(blank.meta.total).toBe(5);
      expect(blank.meta).not.toHaveProperty('query');
    });

    it('never returns drafts, unpublished or deleted articles', async () => {
      expect((await list('q=secret')).meta.total).toBe(0);
      const all = await list('limit=50');
      expect(all.data.every((a) => a.status === 'PUBLISHED')).toBe(true);
      expect(all.data.map((a) => a.slug)).not.toContain('deleted-climate');
    });

    it('treats injection-like input as plain search text', async () => {
      const inputs = [
        "'; DROP TABLE articles; --",
        'climate & | ! :* ( )',
        '<script>alert(1)</script>',
        '"unterminated phrase',
        '-',
        'a\u0000b',
        "' OR 1=1 --",
      ];
      for (const q of inputs) {
        const res = await ctx
          .http()
          .get(`${API}/articles?q=${encodeURIComponent(q)}`);
        expect({ q, status: res.status }).toEqual({ q, status: 200 });
      }
      const res = await ctx
        .http()
        .get(`${API}/search/facets?q=${encodeURIComponent("' OR 1=1 --")}`)
        .expect(200);
      expect((res.body as Facets).categories).toEqual([]);
      expect((await list('')).meta.total).toBe(5);
    });

    it('rejects a query over 200 characters', async () => {
      const res = await ctx
        .http()
        .get(`${API}/articles?q=${'x'.repeat(201)}`)
        .expect(400);
      expectErrorShape(res.body, 400, 'VALIDATION_ERROR');
    });
  });

  describe('filters', () => {
    it('combine category, tags (any/all), author, dates and search', async () => {
      expect(await sortedSlugs('category=politics&tags=energy')).toEqual([
        'climate-deal',
        'coal-plants',
      ]);
      expect(await slugs('tags=climate,coal&tagMode=all')).toEqual([
        'coal-plants',
      ]);
      expect(await sortedSlugs('tags=climate,solar&tagMode=any')).toEqual([
        'climate-deal',
        'coal-plants',
        'solar-boom',
      ]);
      expect(await slugs('tags=climate,solar&tagMode=all')).toEqual([]);
      expect(await slugs(`category=politics&author=${w.bob}`)).toEqual([
        'coal-plants',
      ]);
      expect(await slugs(`from=${isoDay(daysAgo(7))}&sort=oldest`)).toEqual([
        'shoes-review',
        'solar-boom',
        'glacier-notes',
      ]);
      expect(
        await slugs(
          `from=${isoDay(daysAgo(30))}&to=${isoDay(daysAgo(7))}&sort=oldest`,
        ),
      ).toEqual(['coal-plants', 'climate-deal']);
      expect(await slugs('q=energy&category=politics')).toEqual([
        'coal-plants',
      ]);
      expect(
        await slugs(`q=climate&tags=energy&author=${w.alice}&sort=newest`),
      ).toEqual(['solar-boom', 'climate-deal']);
    });

    it('unknown category or tag slugs give an empty result, not 404', async () => {
      const cat = await list('category=no-such-category');
      expect(cat.data).toEqual([]);
      expect(cat.meta.total).toBe(0);
      expect((await list('tags=no-such-tag')).data).toEqual([]);
    });

    it('rejects from after to with INVALID_DATE_RANGE', async () => {
      const res = await ctx
        .http()
        .get(`${API}/articles?from=2026-12-06&to=2026-12-05`)
        .expect(400);
      expectErrorShape(res.body, 400, 'INVALID_DATE_RANGE');
      await ctx
        .http()
        .get(`${API}/articles?from=2026-12-05&to=2026-12-05`)
        .expect(200);
      const facets = await ctx
        .http()
        .get(`${API}/search/facets?from=2026-12-06&to=2026-12-05`)
        .expect(400);
      expectErrorShape(facets.body, 400, 'INVALID_DATE_RANGE');
    });

    it('validates sort, tagMode and the tag limit', async () => {
      await ctx.http().get(`${API}/articles?sort=title`).expect(400);
      await ctx.http().get(`${API}/articles?tagMode=some`).expect(400);
      const tags = Array.from({ length: 11 }, (_, i) => `t${i}`).join(',');
      await ctx.http().get(`${API}/articles?tags=${tags}`).expect(400);
      await ctx.http().get(`${API}/articles?from=2026-02-30`).expect(400);
    });
  });

  describe('sorting and pagination', () => {
    it('paginates with correct meta and a stable order', async () => {
      const all = await slugs('limit=50');
      expect(all).toEqual([
        'glacier-notes',
        'solar-boom',
        'shoes-review',
        'climate-deal',
        'coal-plants',
      ]);
      const pages: string[] = [];
      for (const page of [1, 2, 3]) {
        const body = await list(`limit=2&page=${page}`);
        expect(body.meta).toEqual({
          page,
          limit: 2,
          total: 5,
          totalPages: 3,
        });
        pages.push(...body.data.map((a) => a.slug));
      }
      expect(pages).toEqual(all);
      expect((await list('limit=2&page=4')).data).toEqual([]);
    });

    it('sorts popular and oldest', async () => {
      expect((await slugs('sort=popular'))[0]).toBe('shoes-review');
      expect((await slugs('sort=oldest'))[0]).toBe('coal-plants');
    });
  });

  describe('GET /search/facets', () => {
    it('counts categories, tags and authors over the whole result set', async () => {
      const res = await ctx.http().get(`${API}/search/facets`).expect(200);
      const body = res.body as Facets;
      expect(body.categories).toEqual([
        { slug: 'politics', name: 'Politics', count: 2 },
        { slug: 'tech', name: 'Tech', count: 2 },
        { slug: 'sport', name: 'Sport', count: 1 },
      ]);
      expect(body.tags).toEqual([
        { slug: 'energy', name: 'Energy', count: 3 },
        { slug: 'climate', name: 'Climate', count: 2 },
        { slug: 'coal', name: 'Coal', count: 1 },
        { slug: 'running', name: 'Running', count: 1 },
        { slug: 'solar', name: 'Solar', count: 1 },
      ]);
      expect(body.authors).toEqual([
        { id: w.alice, name: 'Alice Writer', count: 2 },
        { id: w.bob, name: 'Bob Runner', count: 2 },
        { id: w.carol, name: 'Carol Notes', count: 1 },
      ]);
    });

    it('follows the search and filters (and ignores page/sort)', async () => {
      const res = await ctx
        .http()
        .get(`${API}/search/facets?q=climate&page=3&sort=newest`)
        .expect(200);
      const body = res.body as Facets;
      expect(body.categories.map((c) => [c.slug, c.count])).toEqual([
        ['politics', 1],
        ['sport', 1],
        ['tech', 1],
      ]);
      expect(body.tags.find((t) => t.slug === 'energy')?.count).toBe(2);
      expect(body.tags.find((t) => t.slug === 'climate')?.count).toBe(1);

      const filtered = (
        await ctx
          .http()
          .get(`${API}/search/facets?tags=climate,coal&tagMode=all`)
          .expect(200)
      ).body as Facets;
      expect(filtered.authors).toEqual([
        { id: w.bob, name: 'Bob Runner', count: 1 },
      ]);
    });
  });

  describe('GET /authors', () => {
    const authors = async (q: string) =>
      (
        await ctx
          .http()
          .get(`${API}/authors?q=${encodeURIComponent(q)}`)
          .expect(200)
      ).body as {
        id: string;
        name: string;
        avatarUrl: string | null;
        publishedCount: number;
      }[];

    it('matches name prefixes of authors with published articles', async () => {
      expect(await authors('al')).toEqual([
        {
          id: w.alice,
          name: 'Alice Writer',
          avatarUrl: null,
          publishedCount: 2,
        },
      ]);
      expect((await authors('run')).map((a) => a.id)).toEqual([w.bob]);
      expect((await authors('WRI')).map((a) => a.id)).toEqual([w.alice]);
      expect(await authors('%')).toEqual([]);
      expect(await authors('zzz')).toEqual([]);
    });

    it('lists the most published authors with no query', async () => {
      expect((await authors('')).map((a) => a.id)).toEqual([
        w.alice,
        w.bob,
        w.carol,
      ]);
    });
  });

  describe('GET /users/:id/profile', () => {
    it('returns public fields and the published count', async () => {
      const res = await ctx
        .http()
        .get(`${API}/users/${w.alice}/profile`)
        .expect(200);
      expect(res.body).toEqual({
        id: w.alice,
        name: 'Alice Writer',
        bio: null,
        avatarUrl: null,
        role: 'WRITER',
        publishedCount: 2,
        joinedAt: expect.any(String),
      });
      const drafty = await ctx
        .http()
        .get(`${API}/users/${w.drafty}/profile`)
        .expect(200);
      expect((drafty.body as { publishedCount: number }).publishedCount).toBe(
        0,
      );
    });

    it('404s for inactive or missing users', async () => {
      await ctx.http().get(`${API}/users/${w.gone}/profile`).expect(404);
      await ctx
        .http()
        .get(`${API}/users/00000000-0000-4000-8000-000000000000/profile`)
        .expect(404);
    });
  });
});
