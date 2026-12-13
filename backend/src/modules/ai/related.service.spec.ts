import { DataSource } from 'typeorm';
import { ArticleStatus as S } from '../../common/enums/article-status.enum';
import { Article } from '../articles/entities/article.entity';
import { AiClient, AiServiceError } from './ai.client';
import { RelatedService } from './related.service';

const SELF = '00000000-0000-4000-8000-000000000001';
const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';
const C = '00000000-0000-4000-8000-00000000000c';

function article(id: string): Article {
  return {
    id,
    title: `T ${id.slice(-1)}`,
    slug: `t-${id.slice(-1)}`,
    status: S.PUBLISHED,
    authorId: 'w',
    bodyText: 'text',
    categoryId: 'cat',
    tags: [],
  } as unknown as Article;
}

function setup(opts: {
  self?: Article | null;
  published?: string[];
  fallbackRows?: unknown[];
}) {
  const repo = {
    findOne: jest.fn(() =>
      Promise.resolve(opts.self === undefined ? article(SELF) : opts.self),
    ),
    find: jest.fn(() => Promise.resolve([A, B, C].map(article))),
  };
  const query = jest.fn((sql: string) => {
    if (sql.includes('shared_tags')) {
      return Promise.resolve(opts.fallbackRows ?? []);
    }
    return Promise.resolve((opts.published ?? []).map((id) => ({ id })));
  });
  const dataSource = {
    getRepository: () => repo,
    query,
  } as unknown as DataSource;
  const client = { related: jest.fn() };
  const service = new RelatedService(dataSource, client as unknown as AiClient);
  return { service, client, query };
}

describe('RelatedService.forPublished', () => {
  it('uses the AI order, mapped to published articles', async () => {
    const t = setup({ published: [A, C] });
    t.client.related.mockResolvedValueOnce([
      { articleId: C, score: 0.5 },
      { articleId: B, score: 0.4 }, // not published
      { articleId: A, score: 0.3 },
    ]);
    const res = await t.service.forPublished(SELF);
    expect(res.source).toBe('ai');
    expect(res.items.map((i) => i.id)).toEqual([C, A]);
  });

  it('falls back to shared tags / category when the AI fails', async () => {
    const t = setup({
      fallbackRows: [
        {
          id: B,
          shared_tags: 2,
          same_category: false,
          published_at: new Date('2026-01-01'),
        },
        {
          id: A,
          shared_tags: 0,
          same_category: true,
          published_at: new Date('2026-12-01'),
        },
      ],
    });
    t.client.related.mockRejectedValueOnce(
      new AiServiceError('http', '/related', 500),
    );
    const res = await t.service.forPublished(SELF);
    expect(res.source).toBe('fallback');
    expect(res.items.map((i) => i.id)).toEqual([B, A]);
  });

  it('falls back when the AI returns nothing usable', async () => {
    const t = setup({ published: [], fallbackRows: [] });
    t.client.related.mockResolvedValueOnce([
      { articleId: 'not-a-uuid', score: 1 },
    ]);
    const res = await t.service.forPublished(SELF);
    expect(res).toEqual({ items: [], source: 'fallback' });
  });

  it('404 for an article that is not published', async () => {
    const t = setup({ self: null });
    await expect(t.service.forPublished(SELF)).rejects.toMatchObject({
      status: 404,
    });
  });
});
