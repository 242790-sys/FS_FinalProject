import { countWords } from '../../common/utils/html';
import { buildArticleContent } from '../../modules/articles/article-content';
import { normalizeTagList } from '../../modules/tags/tag-normalize';
import { seedUuid } from './run-seed';
import {
  SEED_COMMENTS,
  SEED_LIKERS,
  SEED_NOTIFICATIONS,
} from './seed-engagement';
import { SEED_AI_SUGGESTIONS } from './seed-ai';
import { SEED_USERS } from './seed-users';
import {
  buildSeedBody,
  SEED_CATEGORIES,
  SEED_DRAFTS,
  SEED_PUBLISHED,
  SEED_WORKFLOW,
} from './seed-content';

describe('seed content', () => {
  const slugs = new Set(SEED_CATEGORIES.map((c) => c.slug));

  it('has ~30 published articles of at least 200 words', () => {
    expect(SEED_PUBLISHED.length).toBeGreaterThanOrEqual(30);
    SEED_PUBLISHED.forEach((a, i) => {
      const { bodyText, readingMinutes } = buildArticleContent(
        buildSeedBody(a, i),
      );
      expect(countWords(bodyText)).toBeGreaterThanOrEqual(200);
      expect(readingMinutes).toBeGreaterThanOrEqual(1);
    });
  });

  it('uses known categories, valid tags and unique keys and titles', () => {
    const all = [...SEED_PUBLISHED, ...SEED_DRAFTS, ...SEED_WORKFLOW];
    for (const a of SEED_PUBLISHED) expect(slugs.has(a.category)).toBe(true);
    for (const a of all) expect(() => normalizeTagList(a.tags)).not.toThrow();
    expect(new Set(all.map((a) => a.key)).size).toBe(all.length);
    expect(new Set(all.map((a) => a.title)).size).toBe(all.length);
  });

  it('has workflow articles in every in-review status, with feedback where required', () => {
    const statuses = SEED_WORKFLOW.map((a) => a.status);
    expect(statuses.filter((s) => s === 'UNDER_REVIEW')).toHaveLength(3);
    for (const s of ['CHANGES_REQUESTED', 'APPROVED', 'REJECTED'] as const) {
      expect(statuses).toContain(s);
    }
    SEED_WORKFLOW.forEach((a, i) => {
      expect(slugs.has(a.category)).toBe(true);
      expect(normalizeTagList(a.tags).length).toBeLessThanOrEqual(5);
      const { bodyText } = buildArticleContent(
        buildSeedBody(a, SEED_PUBLISHED.length + SEED_DRAFTS.length + i),
      );
      expect(countWords(bodyText)).toBeGreaterThanOrEqual(200);
      if (a.status !== 'UNDER_REVIEW') expect(a.editor).toBeTruthy();
      if (a.status === 'CHANGES_REQUESTED' || a.status === 'REJECTED') {
        expect(a.feedback?.trim()).toBeTruthy();
      }
    });
  });

  it('builds stable, valid UUIDs from seed keys', () => {
    const id = seedUuid('article:x');
    expect(id).toBe(seedUuid('article:x'));
    expect(id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
  });

  it('engagement data refers to existing articles, users and earlier parents', () => {
    const published = new Set(SEED_PUBLISHED.map((a) => a.key));
    const workflow = new Set(SEED_WORKFLOW.map((a) => a.key));
    const all = new Set([
      ...published,
      ...workflow,
      ...SEED_DRAFTS.map((a) => a.key),
    ]);
    const emails = new Set(SEED_USERS.map((u) => u.email));
    const seen = new Map<string, (typeof SEED_COMMENTS)[number]>();
    let hidden = 0;
    for (const c of SEED_COMMENTS) {
      expect(seen.has(c.key)).toBe(false);
      expect(emails.has(c.author)).toBe(true);
      if (c.type === 'EDITORIAL') expect(workflow.has(c.article)).toBe(true);
      else expect(published.has(c.article)).toBe(true);
      const body = c.body.trim();
      expect(body.length).toBeGreaterThan(0);
      expect(body.length).toBeLessThanOrEqual(2000);
      expect(c.body).not.toMatch(/<[a-z]/i);
      if (c.parent) {
        const parent = seen.get(c.parent);
        expect(parent).toBeDefined();
        expect(parent?.parent).toBeUndefined();
        expect(parent?.article).toBe(c.article);
        expect(parent?.type ?? 'PUBLIC').toBe(c.type ?? 'PUBLIC');
      }
      if (c.hiddenBy) hidden += 1;
      seen.set(c.key, c);
    }
    expect(hidden).toBeGreaterThanOrEqual(1);
    for (const e of SEED_LIKERS) expect(emails.has(e)).toBe(true);
    for (const n of SEED_NOTIFICATIONS) {
      expect(emails.has(n.recipient)).toBe(true);
      expect(all.has(n.article)).toBe(true);
      if (n.link === 'article') expect(published.has(n.article)).toBe(true);
    }
  });

  it('AI suggestions refer to submitted seed articles with valid labels and values', () => {
    const submitted = new Set(
      [...SEED_PUBLISHED, ...SEED_WORKFLOW].map((a) => a.key),
    );
    const labels = new Set(SEED_CATEGORIES.map((c) => c.aiLabel));
    expect(SEED_AI_SUGGESTIONS.length).toBeGreaterThanOrEqual(5);
    expect(new Set(SEED_AI_SUGGESTIONS.map((s) => s.key)).size).toBe(
      SEED_AI_SUGGESTIONS.length,
    );
    for (const s of SEED_AI_SUGGESTIONS) {
      expect(submitted.has(s.article)).toBe(true);
      expect(labels.has(s.suggested)).toBe(true);
      expect(s.confidence).toBeGreaterThanOrEqual(0);
      expect(s.confidence).toBeLessThanOrEqual(1);
      expect(s.tags.length).toBeLessThanOrEqual(5);
      for (const t of s.acceptedTags ?? []) expect(s.tags).toContain(t);
    }
    const decided = SEED_AI_SUGGESTIONS.map((s) => s.acceptedCategory);
    expect(decided).toContain(true);
    expect(decided).toContain(false);
  });
});
