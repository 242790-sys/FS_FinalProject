import { Role } from '../src/common/enums/role.enum';
import { VersionsService } from '../src/modules/versions/versions.service';
import {
  API,
  createTestApp,
  expectErrorShape,
  insertCategory,
  insertUser,
  login,
  LoginResult,
  TestContext,
} from './utils/test-app';

interface ArticleBody {
  id: string;
  title: string;
  excerpt: string;
  bodyHtml: string;
  status: string;
  currentVersion: number;
  category: { id: string } | null;
  tags: { slug: string }[];
}

interface VersionSummary {
  versionNumber: number;
  reason: string;
  restoredFrom: number | null;
  statusAtSave: string;
  createdBy: { id: string; name: string };
  createdAt: string;
  title: string;
}

interface VersionDetail extends VersionSummary {
  excerpt: string | null;
  bodyHtml: string;
  category: { id: string; name: string; slug: string } | null;
  tagSlugs: string[];
}

const LONG_BODY = `<p>${'Sonder '.repeat(210).trim()}</p>`;
const MISSING = '00000000-0000-4000-8000-000000000000';

/** FR-05 / docs/04 §6: version history, restore, and the append-only guarantees. */
describe('Versions (e2e)', () => {
  let ctx: TestContext;
  const ids: Record<string, string> = {};
  const sessions: Record<string, LoginResult> = {};
  let categoryId: string;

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
    categoryId = await insertCategory(ctx.dataSource, {
      name: 'Technology',
      slug: 'tech',
    });
  });

  afterAll(async () => {
    await ctx?.app.close();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  const auth = (key: string) => ({
    Authorization: `Bearer ${sessions[key].accessToken}`,
  });

  const create = async (
    body: Record<string, unknown> = {},
    who = 'writer',
  ): Promise<ArticleBody> => {
    const res = await ctx
      .http()
      .post(`${API}/articles`)
      .set(auth(who))
      .send({
        title: 'Versioned article',
        bodyHtml: LONG_BODY,
        categoryId,
        tags: ['alpha', 'beta'],
        ...body,
      })
      .expect(201);
    return res.body as ArticleBody;
  };

  const patch = (id: string, body: Record<string, unknown>, who = 'writer') =>
    ctx.http().patch(`${API}/articles/${id}`).set(auth(who)).send(body);

  const list = (id: string, who = 'writer') =>
    ctx.http().get(`${API}/articles/${id}/versions`).set(auth(who));

  const getVersion = (id: string, n: number | string, who = 'writer') =>
    ctx.http().get(`${API}/articles/${id}/versions/${n}`).set(auth(who));

  const restore = (id: string, n: number, who = 'writer') =>
    ctx
      .http()
      .post(`${API}/articles/${id}/versions/${n}/restore`)
      .set(auth(who))
      .send();

  const versionsOf = async (id: string): Promise<VersionSummary[]> =>
    (await list(id).expect(200)).body as VersionSummary[];

  const submit = (id: string) =>
    ctx
      .http()
      .post(`${API}/articles/${id}/submit`)
      .set(auth('writer'))
      .send()
      .expect(200);

  const review = (id: string, body: Record<string, unknown>) =>
    ctx
      .http()
      .post(`${API}/articles/${id}/review`)
      .set(auth('editor'))
      .send(body)
      .expect(200);

  /** A writer's article moved to CHANGES_REQUESTED through the real workflow. */
  const changesRequested = async (): Promise<ArticleBody> => {
    const a = await create();
    await submit(a.id);
    await review(a.id, {
      decision: 'CHANGES_REQUESTED',
      feedback: 'Tighten the intro.',
    });
    return a;
  };

  // ------------------------------------------------------------- snapshots

  describe('snapshot policy', () => {
    it('create records v1 (SAVE) and exposes currentVersion', async () => {
      const a = await create();
      expect(a.currentVersion).toBe(1);
      const versions = await versionsOf(a.id);
      expect(versions).toEqual([
        {
          versionNumber: 1,
          reason: 'SAVE',
          restoredFrom: null,
          statusAtSave: 'DRAFT',
          createdBy: { id: ids.writer, name: 'Test writer' },
          createdAt: expect.any(String),
          title: 'Versioned article',
        },
      ]);
    });

    it('a save without changes adds no version; each change adds exactly one', async () => {
      const a = await create();

      // Same values again (tags in another order): no-op.
      const same = await patch(a.id, {
        title: 'Versioned article',
        tags: ['beta', 'alpha'],
        categoryId,
      }).expect(200);
      expect((same.body as ArticleBody).currentVersion).toBe(1);
      expect(await versionsOf(a.id)).toHaveLength(1);

      const steps: Record<string, unknown>[] = [
        { title: 'New title' },
        { excerpt: 'A fresh excerpt.' },
        { bodyHtml: `${LONG_BODY}<p>One more paragraph.</p>` },
        { tags: ['alpha'] },
        { categoryId: null },
      ];
      for (const [i, step] of steps.entries()) {
        const res = await patch(a.id, step).expect(200);
        expect((res.body as ArticleBody).currentVersion).toBe(i + 2);
      }
      const versions = await versionsOf(a.id);
      expect(versions.map((v) => v.versionNumber)).toEqual([6, 5, 4, 3, 2, 1]);
      expect(versions.every((v) => v.reason === 'SAVE')).toBe(true);

      const v5 = (await getVersion(a.id, 5).expect(200)).body as VersionDetail;
      expect(v5.tagSlugs).toEqual(['alpha']);
      expect(v5.category).toEqual({
        id: categoryId,
        name: 'Technology',
        slug: 'tech',
      });
      const v6 = (await getVersion(a.id, 6).expect(200)).body as VersionDetail;
      expect(v6.category).toBeNull();
    });

    it('submit and publish snapshot with their reasons; review rows point at the reviewed version', async () => {
      const a = await create();
      await submit(a.id);
      await review(a.id, { decision: 'APPROVED', publish: true });

      const versions = await versionsOf(a.id);
      expect(
        versions.map((v) => [v.versionNumber, v.reason, v.statusAtSave]),
      ).toEqual([
        [3, 'PUBLISH', 'PUBLISHED'],
        [2, 'SUBMIT', 'UNDER_REVIEW'],
        [1, 'SAVE', 'DRAFT'],
      ]);
      expect(versions[0].createdBy.id).toBe(ids.editor);

      const reviews = await ctx
        .http()
        .get(`${API}/articles/${a.id}/reviews`)
        .set(auth('writer'))
        .expect(200);
      expect(
        (reviews.body as { versionNumber: number }[])[0].versionNumber,
      ).toBe(2);
      const row: { current_version: number }[] = await ctx.dataSource.query(
        'SELECT current_version FROM articles WHERE id = $1',
        [a.id],
      );
      expect(row[0].current_version).toBe(3);
    });

    it('a CHANGES_REQUESTED save with no content change reopens but adds no version', async () => {
      const a = await changesRequested();
      const res = await patch(a.id, { title: 'Versioned article' }).expect(200);
      expect((res.body as ArticleBody).status).toBe('DRAFT');
      expect((res.body as ArticleBody).currentVersion).toBe(2);
    });
  });

  // ------------------------------------------------------------------ reads

  describe('GET versions', () => {
    it('returns the full snapshot', async () => {
      const a = await create({ excerpt: 'First excerpt.' });
      const res = await getVersion(a.id, 1).expect(200);
      expect(res.body).toEqual({
        versionNumber: 1,
        reason: 'SAVE',
        restoredFrom: null,
        statusAtSave: 'DRAFT',
        createdBy: { id: ids.writer, name: 'Test writer' },
        createdAt: expect.any(String),
        title: 'Versioned article',
        excerpt: 'First excerpt.',
        bodyHtml: a.bodyHtml,
        category: { id: categoryId, name: 'Technology', slug: 'tech' },
        tagSlugs: ['alpha', 'beta'],
      });
    });

    it('404 for a missing or malformed version number and for a missing article', async () => {
      const a = await create();
      expectErrorShape((await getVersion(a.id, 99)).body, 404, 'NOT_FOUND');
      expect((await getVersion(a.id, 'abc')).status).toBe(404);
      expect((await getVersion(a.id, 0)).status).toBe(404);
      expect((await list(MISSING)).status).toBe(404);
    });

    it('access: author and admin always, editor once submitted, others 404/403', async () => {
      const a = await create();
      await list(a.id, 'admin').expect(200);
      expect((await list(a.id, 'editor')).status).toBe(404); // drafts are private
      expect((await list(a.id, 'writer2')).status).toBe(404);
      expect((await getVersion(a.id, 1, 'writer2')).status).toBe(404);
      expect((await list(a.id, 'reader')).status).toBe(403);
      expect((await getVersion(a.id, 1, 'reader')).status).toBe(403);
      expect(
        (await ctx.http().get(`${API}/articles/${a.id}/versions`)).status,
      ).toBe(401);

      await submit(a.id);
      const editorList = await list(a.id, 'editor').expect(200);
      expect((editorList.body as VersionSummary[]).length).toBe(2);
      await getVersion(a.id, 1, 'editor').expect(200);
    });
  });

  // ---------------------------------------------------------------- restore

  describe('POST restore', () => {
    it('copies the snapshot back, rewrites tags, records RESTORE and logs it', async () => {
      const a = await create({ excerpt: 'Original excerpt.' });
      await patch(a.id, {
        title: 'Rewritten',
        excerpt: 'Changed excerpt.',
        tags: ['gamma', 'delta', 'alpha'],
      }).expect(200);

      const res = await restore(a.id, 1).expect(201);
      const body = res.body as ArticleBody;
      expect(body).toEqual(
        expect.objectContaining({
          title: 'Versioned article',
          excerpt: 'Original excerpt.',
          status: 'DRAFT',
          currentVersion: 3,
        }),
      );
      expect(body.tags.map((t) => t.slug).sort()).toEqual(['alpha', 'beta']);

      const versions = await versionsOf(a.id);
      expect(versions[0]).toEqual(
        expect.objectContaining({
          versionNumber: 3,
          reason: 'RESTORE',
          restoredFrom: 1,
          title: 'Versioned article',
        }),
      );
      const v3 = (await getVersion(a.id, 3).expect(200)).body as VersionDetail;
      expect(v3.tagSlugs).toEqual(['alpha', 'beta']);

      // History is not rewritten.
      const v2 = (await getVersion(a.id, 2).expect(200)).body as VersionDetail;
      expect(v2.title).toBe('Rewritten');

      const logs: { metadata: Record<string, unknown> }[] =
        await ctx.dataSource.query(
          `SELECT metadata FROM activity_logs WHERE entity_id = $1 AND action = 'ARTICLE_VERSION_RESTORED'`,
          [a.id],
        );
      expect(logs).toHaveLength(1);
      expect(logs[0].metadata).toEqual(
        expect.objectContaining({ from: 1, to: 3 }),
      );
    });

    it('re-creates tags that were deleted since the snapshot and drops a deleted category', async () => {
      const cat2 = await insertCategory(ctx.dataSource, {
        name: 'Science',
        slug: 'science',
      });
      const a = await create({ categoryId: cat2, tags: ['ephemeral'] });
      await patch(a.id, { categoryId, tags: ['alpha'] }).expect(200);

      // The old category and tag disappear (FK SET NULL passes the append-only trigger).
      await ctx
        .http()
        .delete(`${API}/categories/${cat2}`)
        .set(auth('admin'))
        .expect(204);
      await ctx.dataSource.query(`DELETE FROM tags WHERE slug = 'ephemeral'`);

      const v1 = (await getVersion(a.id, 1).expect(200)).body as VersionDetail;
      expect(v1.category).toBeNull();
      expect(v1.tagSlugs).toEqual(['ephemeral']);

      const res = await restore(a.id, 1).expect(201);
      const body = res.body as ArticleBody;
      expect(body.category).toBeNull();
      expect(body.tags.map((t) => t.slug)).toEqual(['ephemeral']);
    });

    it('moves CHANGES_REQUESTED back to DRAFT', async () => {
      const a = await changesRequested();
      const res = await restore(a.id, 1).expect(201);
      expect((res.body as ArticleBody).status).toBe('DRAFT');
      const versions = await versionsOf(a.id);
      expect(versions[0]).toEqual(
        expect.objectContaining({
          versionNumber: 3,
          reason: 'RESTORE',
          restoredFrom: 1,
          statusAtSave: 'DRAFT',
        }),
      );
      const reopened: { n: number }[] = await ctx.dataSource.query(
        `SELECT count(*)::int AS n FROM activity_logs WHERE entity_id = $1 AND action = 'ARTICLE_REOPENED'`,
        [a.id],
      );
      expect(reopened[0].n).toBe(1);
    });

    it('409 ARTICLE_LOCKED in a locked status (author and admin)', async () => {
      const a = await create();
      await submit(a.id);
      const res = await restore(a.id, 1);
      expect(res.status).toBe(409);
      expectErrorShape(res.body, 409, 'ARTICLE_LOCKED');
      expect((await restore(a.id, 1, 'admin')).status).toBe(409);
      expect(await versionsOf(a.id)).toHaveLength(2);
    });

    it('role and ownership checks', async () => {
      const a = await changesRequested();
      expect((await restore(a.id, 1, 'writer2')).status).toBe(404);
      expect((await restore(a.id, 1, 'reader')).status).toBe(403);
      // Editors can read the history but cannot restore.
      await list(a.id, 'editor').expect(200);
      expect((await restore(a.id, 1, 'editor')).status).toBe(403);
      expect((await restore(a.id, 99)).status).toBe(404);
      expect(await versionsOf(a.id)).toHaveLength(2);
    });

    it('an admin can restore another writer’s draft', async () => {
      const a = await create();
      await patch(a.id, { title: 'Second take' }).expect(200);
      const res = await restore(a.id, 1, 'admin').expect(201);
      expect((res.body as ArticleBody).title).toBe('Versioned article');
      const versions = await versionsOf(a.id);
      expect(versions[0].createdBy.id).toBe(ids.admin);
    });
  });

  // -------------------------------------------------------------- integrity

  describe('integrity', () => {
    it('a failing snapshot rolls the whole save back', async () => {
      const a = await create();
      jest
        .spyOn(ctx.app.get(VersionsService), 'snapshot')
        .mockRejectedValueOnce(new Error('snapshot failed'));
      const res = await patch(a.id, {
        title: 'Should not stick',
        tags: ['zeta'],
      });
      expect(res.status).toBe(500);

      const rows: { title: string; current_version: number }[] =
        await ctx.dataSource.query(
          'SELECT title, current_version FROM articles WHERE id = $1',
          [a.id],
        );
      expect(rows[0]).toEqual({
        title: 'Versioned article',
        current_version: 1,
      });
      const tags: { slug: string }[] = await ctx.dataSource.query(
        `SELECT t.slug FROM article_tags atg JOIN tags t ON t.id = atg.tag_id
          WHERE atg.article_id = $1 ORDER BY t.slug`,
        [a.id],
      );
      expect(tags.map((t) => t.slug)).toEqual(['alpha', 'beta']);
      const logs: { n: number }[] = await ctx.dataSource.query(
        `SELECT count(*)::int AS n FROM activity_logs WHERE entity_id = $1 AND action = 'ARTICLE_UPDATED'`,
        [a.id],
      );
      expect(logs[0].n).toBe(0);
    });

    it('a failing snapshot rolls a restore back', async () => {
      const a = await create();
      await patch(a.id, { title: 'Second take' }).expect(200);
      jest
        .spyOn(ctx.app.get(VersionsService), 'snapshot')
        .mockRejectedValueOnce(new Error('snapshot failed'));
      expect((await restore(a.id, 1)).status).toBe(500);
      const rows: { title: string }[] = await ctx.dataSource.query(
        'SELECT title FROM articles WHERE id = $1',
        [a.id],
      );
      expect(rows[0].title).toBe('Second take');
      expect(await versionsOf(a.id)).toHaveLength(2);
    });

    it('the DB rejects UPDATE and DELETE on article_versions and article_reviews', async () => {
      const a = await changesRequested();
      await expect(
        ctx.dataSource.query(
          `UPDATE article_versions SET title = 'hacked' WHERE article_id = $1`,
          [a.id],
        ),
      ).rejects.toThrow(/append-only/);
      await expect(
        ctx.dataSource.query(
          'DELETE FROM article_versions WHERE article_id = $1',
          [a.id],
        ),
      ).rejects.toThrow(/append-only/);
      await expect(
        ctx.dataSource.query(
          `UPDATE article_reviews SET feedback = 'rewritten' WHERE article_id = $1`,
          [a.id],
        ),
      ).rejects.toThrow(/append-only/);
      await expect(
        ctx.dataSource.query(
          'DELETE FROM article_reviews WHERE article_id = $1',
          [a.id],
        ),
      ).rejects.toThrow(/append-only/);
    });

    it('a hard article delete still cascades to its versions and reviews', async () => {
      const a = await changesRequested();
      await ctx.dataSource.query('DELETE FROM articles WHERE id = $1', [a.id]);
      const rows: { v: number; r: number }[] = await ctx.dataSource.query(
        `SELECT (SELECT count(*)::int FROM article_versions WHERE article_id = $1) AS v,
                (SELECT count(*)::int FROM article_reviews WHERE article_id = $1) AS r`,
        [a.id],
      );
      expect(rows[0]).toEqual({ v: 0, r: 0 });
    });
  });
});
