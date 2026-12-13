import { HttpStatus } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { ArticleStatus as S } from '../../common/enums/article-status.enum';
import { ReviewDecision } from '../../common/enums/review-decision.enum';
import { Role } from '../../common/enums/role.enum';
import { AppException } from '../../common/exceptions/app.exception';
import { ActivityLogService } from '../activity-logs/activity-logs.service';
import { Article } from '../articles/entities/article.entity';
import { ArticleReview } from '../reviews/entities/article-review.entity';
import { SubmitClassification } from './ports/ai-suggest.port';
import { WorkflowService } from './workflow.service';

const AUTHOR = { id: 'author', role: Role.WRITER };
const EDITOR = { id: 'editor', role: Role.EDITOR };
const LONG_BODY = Array.from({ length: 210 }, () => 'word').join(' ');

function makeArticle(overrides: Partial<Article> = {}): Article {
  return {
    id: 'a1',
    authorId: AUTHOR.id,
    categoryId: 'cat',
    title: 'Hello world',
    slug: null,
    excerpt: null,
    bodyHtml: '',
    bodyText: LONG_BODY,
    coverImageUrl: null,
    status: S.DRAFT,
    readingMinutes: 1,
    currentVersion: 0,
    viewCount: 0,
    likeCount: 0,
    commentCount: 0,
    submittedAt: null,
    approvedAt: null,
    publishedAt: null,
    publishedBy: null,
    deletedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

/** In-memory stand-in for the parts of DataSource / EntityManager WorkflowService uses. */
function setup(initial: Article, opts: { affected?: number[] } = {}) {
  let row = { ...initial };
  const affected = [...(opts.affected ?? [])];
  const calls: string[] = [];
  const sets: Record<string, unknown>[] = [];
  const reviews: Partial<ArticleReview>[] = [];

  const articleRepo = {
    findOne: jest.fn(() => Promise.resolve({ ...row })),
    findOneOrFail: jest.fn(() => Promise.resolve({ ...row })),
  };
  const reviewRepo = {
    create: jest.fn((v: Partial<ArticleReview>) => v),
    save: jest.fn((v: Partial<ArticleReview>) => {
      calls.push('review');
      reviews.push(v);
      return Promise.resolve({ ...v, id: 'r1' });
    }),
  };
  const manager = {
    getRepository: jest.fn((entity: unknown) =>
      entity === ArticleReview ? reviewRepo : articleRepo,
    ),
    query: jest.fn((sql: string) => {
      if (sql.includes('count(*)')) return Promise.resolve([{ n: 2 }]);
      if (sql.includes('SELECT slug')) {
        return Promise.resolve([{ slug: 'hello-world' }]);
      }
      return Promise.resolve([]);
    }),
    createQueryBuilder: jest.fn(() => {
      const qb = {
        update: () => qb,
        set: (v: Record<string, unknown>) => {
          sets.push(v);
          return qb;
        },
        where: () => qb,
        execute: () => {
          calls.push('update');
          const n = affected.length ? affected.shift()! : 1;
          if (n) {
            const next = sets[sets.length - 1];
            row = {
              ...row,
              status: next.status as S,
              slug: typeof next.slug === 'string' ? next.slug : row.slug,
            };
          }
          return Promise.resolve({ affected: n });
        },
      };
      return qb;
    }),
  } as unknown as EntityManager;

  const dataSource = {
    getRepository: manager.getRepository,
    manager,
    transaction: jest.fn((cb: (m: EntityManager) => Promise<unknown>) =>
      cb(manager),
    ),
  } as unknown as DataSource;

  const activityLogs = {
    record: jest.fn((input: { action: string }) => {
      calls.push(`log:${input.action}`);
      return Promise.resolve({});
    }),
  } as unknown as ActivityLogService;
  const notifications = {
    notify: jest.fn((_m: EntityManager, input: { type: string }) => {
      calls.push(`notify:${input.type}`);
      return Promise.resolve();
    }),
  };
  const versions = {
    snapshot: jest.fn((_m: EntityManager, _a: Article, reason: string) => {
      calls.push(`version:${reason}`);
      return Promise.resolve();
    }),
  };
  const ai = {
    classifyOnSubmit: jest.fn(() =>
      Promise.resolve<SubmitClassification | null>({
        modelVersion: 'm1',
        category: { label: 'tech', confidence: 0.9 },
        alternatives: [],
        tags: [],
      }),
    ),
    recordOnSubmit: jest.fn(() => {
      calls.push('ai');
      return Promise.resolve();
    }),
    onPublished: jest.fn((id: string) => {
      calls.push(`ai:published:${id}`);
    }),
  };

  const service = new WorkflowService(
    dataSource,
    activityLogs,
    notifications,
    versions,
    ai,
  );
  return {
    service,
    calls,
    sets,
    reviews,
    notifications,
    ai,
    dataSource,
    manager,
    row: () => row,
  };
}

async function errorOf(
  p: Promise<unknown>,
): Promise<{ status: number; code: string }> {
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

describe('WorkflowService', () => {
  it('SUBMIT: classifies before the transaction, then update, version, AI, notify editors, log', async () => {
    const t = setup(makeArticle());
    const dto = await t.service.transition('a1', 'SUBMIT', AUTHOR);
    expect(dto.status).toBe(S.UNDER_REVIEW);
    expect(t.ai.classifyOnSubmit).toHaveBeenCalledTimes(1);
    expect(t.calls).toEqual([
      'update',
      'version:SUBMIT',
      'ai',
      'notify:NEW_SUBMISSION',
      'log:ARTICLE_SUBMITTED',
    ]);
    expect(t.notifications.notify).toHaveBeenCalledWith(
      t.manager,
      expect.objectContaining({ role: Role.EDITOR, excludeIds: [AUTHOR.id] }),
    );
    expect(t.sets[0]).toEqual(
      expect.objectContaining({
        status: S.UNDER_REVIEW,
        submittedAt: expect.any(Function),
      }),
    );
  });

  it('SUBMIT tolerates an AI failure', async () => {
    const t = setup(makeArticle());
    t.ai.classifyOnSubmit.mockRejectedValueOnce(new Error('down'));
    await expect(
      t.service.transition('a1', 'SUBMIT', AUTHOR),
    ).resolves.toBeDefined();
    expect(t.ai.recordOnSubmit).toHaveBeenCalledWith(
      t.manager,
      expect.anything(),
      AUTHOR.id,
      null,
    );
  });

  it('SUBMIT of an incomplete article is 422 ARTICLE_INCOMPLETE and opens no transaction', async () => {
    const t = setup(makeArticle({ bodyText: 'too short', categoryId: null }));
    expect(await errorOf(t.service.transition('a1', 'SUBMIT', AUTHOR))).toEqual(
      {
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: 'ARTICLE_INCOMPLETE',
      },
    );
    expect(t.dataSource.transaction).not.toHaveBeenCalled();
  });

  it('REQUEST_CHANGES writes a review row with the current version and notifies the author', async () => {
    const t = setup(makeArticle({ status: S.UNDER_REVIEW, currentVersion: 3 }));
    await t.service.transition('a1', 'REQUEST_CHANGES', EDITOR, {
      feedback: '  Add sources. ',
    });
    expect(t.reviews[0]).toEqual({
      articleId: 'a1',
      reviewerId: EDITOR.id,
      versionNumber: 3,
      decision: ReviewDecision.CHANGES_REQUESTED,
      feedback: 'Add sources.',
    });
    expect(t.calls).toEqual([
      'update',
      'review',
      'notify:CHANGES_REQUESTED',
      'log:ARTICLE_CHANGES_REQUESTED',
    ]);
  });

  it('a guarded update that matches 0 rows is 409 INVALID_TRANSITION', async () => {
    const t = setup(makeArticle({ status: S.UNDER_REVIEW }), { affected: [0] });
    expect(
      await errorOf(t.service.transition('a1', 'APPROVE', EDITOR)),
    ).toEqual({
      status: HttpStatus.CONFLICT,
      code: 'INVALID_TRANSITION',
    });
    expect(t.calls).toEqual(['update']);
  });

  it('APPROVE with publish does T3 + T7 in one transaction with a unique slug', async () => {
    const t = setup(makeArticle({ status: S.UNDER_REVIEW }));
    const dto = await t.service.transition('a1', 'APPROVE', EDITOR, {
      publish: true,
    });
    expect(dto.status).toBe(S.PUBLISHED);
    expect(t.dataSource.transaction).toHaveBeenCalledTimes(1);
    expect(t.calls).toEqual([
      'update',
      'review',
      'notify:APPROVED',
      'log:ARTICLE_APPROVED',
      'update',
      'version:PUBLISH',
      'notify:PUBLISHED',
      'log:ARTICLE_PUBLISHED',
      'ai:published:a1',
    ]);
    expect(t.sets[0]).toEqual(
      expect.objectContaining({ approvedAt: expect.any(Function) }),
    );
    expect(t.sets[1]).toEqual(
      expect.objectContaining({
        slug: 'hello-world-2',
        publishedBy: EDITOR.id,
      }),
    );
  });

  it('publish:true with another decision is 400', async () => {
    const t = setup(makeArticle({ status: S.UNDER_REVIEW }));
    expect(
      await errorOf(
        t.service.transition('a1', 'REJECT', EDITOR, {
          feedback: 'no',
          publish: true,
        }),
      ),
    ).toEqual({ status: HttpStatus.BAD_REQUEST, code: 'VALIDATION_ERROR' });
  });

  it('propagates a side-effect failure (the real transaction rolls back)', async () => {
    const t = setup(makeArticle({ status: S.APPROVED }));
    t.notifications.notify.mockRejectedValueOnce(new Error('insert failed'));
    await expect(t.service.transition('a1', 'PUBLISH', EDITOR)).rejects.toThrow(
      'insert failed',
    );
    expect(t.ai.onPublished).not.toHaveBeenCalled();
  });

  it('PUBLISH calls the AI onPublished hook only after the transaction committed', async () => {
    const t = setup(makeArticle({ status: S.APPROVED }));
    await t.service.transition('a1', 'PUBLISH', EDITOR);
    expect(t.calls[t.calls.length - 1]).toBe('ai:published:a1');
    expect(t.ai.onPublished).toHaveBeenCalledTimes(1);
  });

  it('a throwing onPublished hook never fails the publish', async () => {
    const t = setup(makeArticle({ status: S.APPROVED }));
    t.ai.onPublished.mockImplementationOnce(() => {
      throw new Error('boom');
    });
    await expect(
      t.service.transition('a1', 'PUBLISH', EDITOR),
    ).resolves.toEqual(expect.objectContaining({ status: S.PUBLISHED }));
  });

  it('decisions without publish do not call onPublished', async () => {
    const t = setup(makeArticle({ status: S.UNDER_REVIEW }));
    await t.service.transition('a1', 'APPROVE', EDITOR);
    expect(t.ai.onPublished).not.toHaveBeenCalled();
  });

  it('reopenOnEditWithin moves CHANGES_REQUESTED to DRAFT and ignores DRAFT', async () => {
    const t = setup(makeArticle({ status: S.CHANGES_REQUESTED }));
    await expect(
      t.service.reopenOnEditWithin(
        t.manager,
        makeArticle({ status: S.CHANGES_REQUESTED }),
        AUTHOR,
      ),
    ).resolves.toBe(S.DRAFT);
    expect(t.calls).toEqual(['update', 'log:ARTICLE_REOPENED']);

    const d = setup(makeArticle());
    await expect(
      d.service.reopenOnEditWithin(d.manager, makeArticle(), AUTHOR),
    ).resolves.toBe(S.DRAFT);
    expect(d.calls).toEqual([]);
  });

  it('a missing article is 404', async () => {
    const t = setup(makeArticle());
    (
      t.dataSource.getRepository(Article).findOne as jest.Mock
    ).mockResolvedValueOnce(null);
    expect(
      (await errorOf(t.service.transition('a1', 'SUBMIT', AUTHOR))).status,
    ).toBe(404);
  });
});
