import { DataSource, EntityManager } from 'typeorm';
import { ArticleSaveHook } from '../articles/article-save.hook';
import { Article } from '../articles/entities/article.entity';
import { SNAPSHOT_SQL, VersionsService } from './versions.service';

interface Row {
  title: string;
  excerpt: string | null;
  body_html: string;
  category_id: string | null;
  tag_slugs: string[];
}

/**
 * In-memory stand-in for the transaction manager: one article row and its versions.
 * SNAPSHOT_SQL bumps the counter and appends a copy, like the real statement.
 */
function fakeManager(initial: Row, currentVersion = 0) {
  const article = { ...initial, current_version: currentVersion };
  const versions: (Row & {
    version_number: number;
    reason: string;
    restored_from: number | null;
  })[] = [];
  const query = jest.fn((sql: string, params: unknown[]) => {
    if (sql === SNAPSHOT_SQL) {
      article.current_version += 1;
      versions.push({
        ...article,
        tag_slugs: [...article.tag_slugs].sort(),
        version_number: article.current_version,
        reason: params[1] as string,
        restored_from: params[2] as number | null,
      });
      return Promise.resolve([{ version_number: article.current_version }]);
    }
    return Promise.resolve([{ ...article }]);
  });
  const repo = {
    findOne: jest.fn(() => {
      const v = versions[versions.length - 1];
      return Promise.resolve(
        v
          ? {
              versionNumber: v.version_number,
              title: v.title,
              excerpt: v.excerpt,
              bodyHtml: v.body_html,
              categoryId: v.category_id,
              tagSlugs: v.tag_slugs,
            }
          : null,
      );
    }),
  };
  const manager = {
    query,
    getRepository: jest.fn(() => repo),
  } as unknown as EntityManager;
  return { manager, article, versions, query };
}

const START: Row = {
  title: 'Hello',
  excerpt: null,
  body_html: '<p>Hi</p>',
  category_id: null,
  tag_slugs: ['b', 'a'],
};
const ARTICLE = { id: 'a1' } as Article;

describe('VersionsService', () => {
  const service = new VersionsService({} as DataSource);

  it('numbers versions 1, 2, 3 … through the atomic bump and passes reason / restoredFrom', async () => {
    const t = fakeManager(START);
    expect(await service.snapshot(t.manager, ARTICLE, 'SAVE', 'u1')).toBe(1);
    expect(await service.snapshot(t.manager, ARTICLE, 'SUBMIT', 'u1')).toBe(2);
    expect(await service.snapshot(t.manager, ARTICLE, 'RESTORE', 'u1', 1)).toBe(
      3,
    );
    expect(
      t.versions.map((v) => [v.version_number, v.reason, v.restored_from]),
    ).toEqual([
      [1, 'SAVE', null],
      [2, 'SUBMIT', null],
      [3, 'RESTORE', 1],
    ]);
    expect(t.query).toHaveBeenLastCalledWith(SNAPSHOT_SQL, [
      'a1',
      'RESTORE',
      1,
      'u1',
    ]);
  });

  it('continues from the article counter', async () => {
    const t = fakeManager(START, 7);
    expect(await service.snapshot(t.manager, ARTICLE, 'PUBLISH', 'u1')).toBe(8);
  });

  it('throws 404 when the article is gone (no row bumped)', async () => {
    const manager = {
      query: jest.fn(() => Promise.resolve([])),
    } as unknown as EntityManager;
    await expect(
      service.snapshot(manager, ARTICLE, 'SAVE', 'u1'),
    ).rejects.toMatchObject({
      status: 404,
    });
  });

  it('snapshotIfChanged: first save always snapshots, unchanged saves do not', async () => {
    const t = fakeManager(START);
    expect(await service.snapshotIfChanged(t.manager, ARTICLE, 'u1')).toBe(1);
    expect(
      await service.snapshotIfChanged(t.manager, ARTICLE, 'u1'),
    ).toBeNull();
    expect(t.versions).toHaveLength(1);
  });

  it('snapshotIfChanged: each content change adds exactly one SAVE version', async () => {
    const t = fakeManager(START);
    await service.snapshot(t.manager, ARTICLE, 'SAVE', 'u1');

    t.article.title = 'Hello again';
    expect(await service.snapshotIfChanged(t.manager, ARTICLE, 'u1')).toBe(2);
    t.article.tag_slugs = ['a', 'b', 'c'];
    expect(await service.snapshotIfChanged(t.manager, ARTICLE, 'u1')).toBe(3);
    t.article.tag_slugs = ['c', 'b', 'a']; // same set, different order
    expect(
      await service.snapshotIfChanged(t.manager, ARTICLE, 'u1'),
    ).toBeNull();
    expect(t.versions.map((v) => v.reason)).toEqual(['SAVE', 'SAVE', 'SAVE']);
  });
});

describe('ArticleSaveHook', () => {
  it('CREATE always records SAVE v1; SAVE goes through change detection', async () => {
    const versions = {
      snapshot: jest.fn(() => Promise.resolve(1)),
      snapshotIfChanged: jest.fn(() => Promise.resolve(null)),
    };
    const hook = new ArticleSaveHook(versions as unknown as VersionsService);
    const manager = {} as EntityManager;
    const base = { manager, article: ARTICLE, actorId: 'u1', tagSlugs: [] };

    await hook.afterSave({ ...base, reason: 'CREATE' });
    expect(versions.snapshot).toHaveBeenCalledWith(
      manager,
      ARTICLE,
      'SAVE',
      'u1',
    );
    expect(versions.snapshotIfChanged).not.toHaveBeenCalled();

    await hook.afterSave({ ...base, reason: 'SAVE' });
    expect(versions.snapshotIfChanged).toHaveBeenCalledWith(
      manager,
      ARTICLE,
      'u1',
    );
    expect(versions.snapshot).toHaveBeenCalledTimes(1);
  });

  it('propagates a snapshot failure so the save transaction rolls back', async () => {
    const versions = {
      snapshot: jest.fn(() => Promise.reject(new Error('boom'))),
      snapshotIfChanged: jest.fn(),
    };
    const hook = new ArticleSaveHook(versions as unknown as VersionsService);
    await expect(
      hook.afterSave({
        manager: {} as EntityManager,
        article: ARTICLE,
        actorId: 'u1',
        reason: 'CREATE',
        tagSlugs: [],
      }),
    ).rejects.toThrow('boom');
  });
});
