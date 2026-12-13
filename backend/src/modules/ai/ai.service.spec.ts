import { HttpStatus } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource, EntityManager } from 'typeorm';
import { ArticleStatus as S } from '../../common/enums/article-status.enum';
import { Role } from '../../common/enums/role.enum';
import { AppException } from '../../common/exceptions/app.exception';
import { AppConfig } from '../../config/configuration';
import { ActivityLogService } from '../activity-logs/activity-logs.service';
import { Article } from '../articles/entities/article.entity';
import { Category } from '../categories/entities/category.entity';
import { AiIndexerService } from './ai-indexer.service';
import { AiSuggestPortAdapter } from './ai-suggest.adapter';
import { AiClassification, AiClient, AiServiceError } from './ai.client';
import { AiService } from './ai.service';
import { AiSuggestion } from './entities/ai-suggestion.entity';
import { RelatedService } from './related.service';

const WRITER = { id: 'w1', role: Role.WRITER };
const OTHER_WRITER = { id: 'w2', role: Role.WRITER };
const EDITOR = { id: 'e1', role: Role.EDITOR };

const CLASSIFICATION: AiClassification = {
  modelVersion: 'tfidf-lr-test',
  category: { label: 'tech', confidence: 0.87 },
  alternatives: [
    { label: 'business', confidence: 0.07 },
    { label: 'health', confidence: 0.03 },
  ],
  tags: ['Artificial Intelligence', 'Healthcare', 'machine learning'],
};

function setup(article: Partial<Article> | null, threshold = 0.45) {
  const saved: Partial<AiSuggestion>[] = [];
  const queries: { sql: string; params: unknown[] }[] = [];
  const articleRow = article
    ? ({
        id: 'a1',
        authorId: WRITER.id,
        status: S.DRAFT,
        title: 'AI in hospitals',
        bodyText: 'Some text about machine learning in healthcare.',
        categoryId: 'c-tech',
        ...article,
      } as Article)
    : null;
  const suggestionRepo = {
    create: jest.fn((v: Partial<AiSuggestion>) => v),
    save: jest.fn((v: Partial<AiSuggestion>) => {
      const row = { ...v, id: `s${saved.length + 1}`, createdAt: new Date(0) };
      saved.push(row);
      return Promise.resolve(row);
    }),
    findOne: jest.fn(() => Promise.resolve(saved[0] ?? null)),
    update: jest.fn(() => Promise.resolve({ affected: 1 })),
  };
  const manager = {
    getRepository: jest.fn((entity: unknown) => {
      if (entity === Article) {
        return { findOne: jest.fn(() => Promise.resolve(articleRow)) };
      }
      if (entity === Category) {
        return {
          find: jest.fn(() =>
            Promise.resolve([
              { id: 'c-tech', name: 'Technology', aiLabel: 'tech' },
              { id: 'c-biz', name: 'Business', aiLabel: 'business' },
            ]),
          ),
        };
      }
      return suggestionRepo;
    }),
    query: jest.fn((sql: string, params: unknown[]) => {
      queries.push({ sql, params });
      if (sql.includes('FROM categories')) {
        return Promise.resolve([{ ai_label: 'tech' }]);
      }
      return Promise.resolve([]);
    }),
  } as unknown as EntityManager;
  const dataSource = {
    manager,
    getRepository: manager.getRepository,
    query: manager.query,
    transaction: (cb: (m: EntityManager) => Promise<unknown>) => cb(manager),
  } as unknown as DataSource;
  const activity = { record: jest.fn(() => Promise.resolve({})) };

  const client = {
    classify: jest.fn(() => Promise.resolve(CLASSIFICATION)),
    health: jest.fn(() =>
      Promise.resolve({ status: 'ok', modelVersion: 'tfidf-lr-test' }),
    ),
  };
  const related = {
    aiRefsForContent: jest.fn(() =>
      Promise.resolve([{ id: 'p1', title: 'P', slug: 'p', score: 0.4 }]),
    ),
  };
  const config = {
    get: () => ({ lowConfidenceThreshold: threshold }),
  } as unknown as ConfigService<AppConfig, true>;
  const service = new AiService(
    dataSource,
    client as unknown as AiClient,
    related as unknown as RelatedService,
    config,
    activity as unknown as ActivityLogService,
  );
  const indexer = { reindexOneInBackground: jest.fn() };
  const adapter = new AiSuggestPortAdapter(
    client as unknown as AiClient,
    service,
    indexer as unknown as AiIndexerService,
  );
  return {
    service,
    adapter,
    client,
    related,
    saved,
    queries,
    manager,
    indexer,
    suggestionRepo,
    activity,
  };
}

async function errorOf(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    const ex = e as AppException;
    return {
      status: ex.getStatus(),
      code: (ex.getResponse() as { error: string }).error,
    };
  }
  throw new Error('expected rejection');
}

describe('AiService.suggest', () => {
  it('stores the suggestion and returns the docs/04 §10 shape with mapped categories', async () => {
    const t = setup({});
    const res = await t.service.suggest('a1', WRITER);
    expect(t.client.classify).toHaveBeenCalledWith(
      'AI in hospitals',
      'Some text about machine learning in healthcare.',
    );
    expect(res).toEqual(
      expect.objectContaining({
        id: 's1',
        modelVersion: 'tfidf-lr-test',
        category: {
          label: 'tech',
          categoryId: 'c-tech',
          name: 'Technology',
          confidence: 0.87,
        },
        tags: ['artificial-intelligence', 'healthcare', 'machine-learning'],
        related: [{ id: 'p1', title: 'P', slug: 'p', score: 0.4 }],
        lowConfidence: false,
      }),
    );
    expect(res.alternatives).toEqual([
      {
        label: 'business',
        categoryId: 'c-biz',
        name: 'Business',
        confidence: 0.07,
      },
      { label: 'health', categoryId: null, name: null, confidence: 0.03 },
    ]);
    expect(t.saved[0]).toEqual(
      expect.objectContaining({
        articleId: 'a1',
        requestedBy: WRITER.id,
        suggestedCategory: 'tech',
        categoryConfidence: 0.87,
        finalCategoryLabel: null,
      }),
    );
  });

  it('flags low confidence below the configured threshold', async () => {
    const t = setup({}, 0.9);
    const res = await t.service.suggest('a1', WRITER);
    expect(res.lowConfidence).toBe(true);
  });

  it('an unmapped top label keeps the label with a null category', async () => {
    const t = setup({});
    t.client.classify.mockResolvedValueOnce({
      ...CLASSIFICATION,
      category: { label: 'health', confidence: 0.6 },
    });
    const res = await t.service.suggest('a1', WRITER);
    expect(res.category).toEqual({
      label: 'health',
      categoryId: null,
      name: null,
      confidence: 0.6,
    });
  });

  it.each([
    ['timeout', new AiServiceError('timeout', '/classify')],
    ['unreachable', new AiServiceError('unreachable', '/classify')],
    ['http 500', new AiServiceError('http', '/classify', 500)],
  ])(
    'AI failure (%s) → 503 AI_UNAVAILABLE, nothing stored',
    async (_n, err) => {
      const t = setup({});
      t.client.classify.mockRejectedValueOnce(err);
      expect(await errorOf(t.service.suggest('a1', WRITER))).toEqual({
        status: HttpStatus.SERVICE_UNAVAILABLE,
        code: 'AI_UNAVAILABLE',
      });
      expect(t.saved).toHaveLength(0);
    },
  );

  it('is author-only: other writer 404, editor 403; locked statuses 409', async () => {
    expect(
      await errorOf(setup({}).service.suggest('a1', OTHER_WRITER)),
    ).toEqual({ status: 404, code: 'NOT_FOUND' });
    expect(
      await errorOf(
        setup({ status: S.UNDER_REVIEW }).service.suggest('a1', EDITOR),
      ),
    ).toEqual({ status: 403, code: 'NOT_ARTICLE_AUTHOR' });
    expect(
      await errorOf(
        setup({ status: S.UNDER_REVIEW }).service.suggest('a1', WRITER),
      ),
    ).toEqual({ status: 409, code: 'ARTICLE_LOCKED' });
    expect(await errorOf(setup(null).service.suggest('a1', WRITER))).toEqual({
      status: 404,
      code: 'NOT_FOUND',
    });
  });

  it('works in CHANGES_REQUESTED too', async () => {
    const t = setup({ status: S.CHANGES_REQUESTED });
    await expect(t.service.suggest('a1', WRITER)).resolves.toBeDefined();
  });
});

describe('AiService.recordAcceptance', () => {
  it('stores accepted tags restricted to the suggestion', async () => {
    const t = setup({});
    await t.service.suggest('a1', WRITER);
    const view = await t.service.recordAcceptance('s1', WRITER, {
      acceptedCategory: true,
      acceptedTags: ['Healthcare', 'not-suggested'],
    });
    expect(view.acceptedCategory).toBe(true);
    expect(view.acceptedTags).toEqual(['healthcare']);
    expect(t.suggestionRepo.update).toHaveBeenCalledWith(
      { id: 's1' },
      { acceptedCategory: true, acceptedTags: ['healthcare'] },
    );
    expect(t.activity.record).toHaveBeenCalledWith(
      expect.objectContaining({
        actorId: WRITER.id,
        action: 'AI_SUGGESTION_ACCEPTED',
        entityType: 'ARTICLE',
        entityId: 'a1',
        metadata: expect.objectContaining({
          suggestionId: 's1',
          category: 'tech',
          tags: ['healthcare'],
        }) as unknown,
      }),
      expect.anything(),
    );
  });

  it('a dismiss (nothing used) is stored but not audited as an acceptance', async () => {
    const t = setup({});
    await t.service.suggest('a1', WRITER);
    await t.service.recordAcceptance('s1', WRITER, {
      acceptedCategory: false,
      acceptedTags: [],
    });
    expect(t.suggestionRepo.update).toHaveBeenCalled();
    expect(t.activity.record).not.toHaveBeenCalled();
  });

  it('only the author may record acceptance', async () => {
    const t = setup({});
    await t.service.suggest('a1', WRITER);
    expect(
      await errorOf(
        t.service.recordAcceptance('s1', OTHER_WRITER, {
          acceptedCategory: true,
          acceptedTags: [],
        }),
      ),
    ).toEqual({ status: 404, code: 'NOT_FOUND' });
  });
});

describe('AiSuggestPortAdapter', () => {
  it('classifyOnSubmit returns null when the AI fails', async () => {
    const t = setup({});
    t.client.classify.mockRejectedValueOnce(
      new AiServiceError('timeout', '/classify'),
    );
    await expect(
      t.adapter.classifyOnSubmit({ title: 't', bodyText: 'b' } as Article),
    ).resolves.toBeNull();
  });

  it('recordOnSubmit with null only back-fills final_category_label on the latest prior suggestion', async () => {
    const t = setup({});
    await t.adapter.recordOnSubmit(
      t.manager,
      { id: 'a1', categoryId: 'c-tech' } as Article,
      WRITER.id,
      null,
    );
    expect(t.saved).toHaveLength(0);
    const update = t.queries.find((q) => q.sql.includes('UPDATE'));
    expect(update?.params).toEqual(['a1', 'tech']);
  });

  it('recordOnSubmit stores the classification with requested_by and the final label', async () => {
    const t = setup({});
    await t.adapter.recordOnSubmit(
      t.manager,
      { id: 'a1', categoryId: 'c-tech' } as Article,
      WRITER.id,
      CLASSIFICATION,
    );
    expect(t.saved[0]).toEqual(
      expect.objectContaining({
        articleId: 'a1',
        requestedBy: WRITER.id,
        finalCategoryLabel: 'tech',
      }),
    );
  });

  it('onPublished hands off to the background indexer', () => {
    const t = setup({});
    t.adapter.onPublished('a1');
    expect(t.indexer.reindexOneInBackground).toHaveBeenCalledWith('a1');
  });
});

describe('AiService.metrics', () => {
  it('reports a null model version when the AI is down', async () => {
    const t = setup({});
    t.client.health.mockRejectedValueOnce(
      new AiServiceError('unreachable', '/health'),
    );
    const m = await t.service.metrics();
    expect(m.modelVersion).toBeNull();
    expect(m.aiStatus).toBe('down');
    expect(m.suggestions).toBe(0);
  });
});
