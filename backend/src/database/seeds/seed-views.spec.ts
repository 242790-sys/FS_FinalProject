import { SEED_PUBLISHED } from './seed-content';
import {
  planSeedViews,
  SEED_VIEW_KEY_PREFIX,
  seededRandom,
} from './seed-views';

const DAY_MS = 86_400_000;
const now = new Date('2026-12-10T12:00:00.000Z');
// Same spread as run-seed.ts: newest first, every other day.
const articles = SEED_PUBLISHED.map((s, i) => ({
  key: s.key,
  id: `id-${i}`,
  publishedAt: new Date(now.getTime() - (1 + i * 2) * DAY_MS),
}));

describe('seed views', () => {
  it('is deterministic for the same input', () => {
    expect(planSeedViews(articles, now)).toEqual(planSeedViews(articles, now));
    expect(seededRandom('a')()).toBe(seededRandom('a')());
  });

  it('plans a few hundred to a couple of thousand rows, unevenly spread', () => {
    const rows = planSeedViews(articles, now);
    expect(rows.length).toBeGreaterThanOrEqual(300);
    expect(rows.length).toBeLessThanOrEqual(2500);
    const perArticle = new Map<string, number>();
    for (const r of rows) {
      perArticle.set(r.articleId, (perArticle.get(r.articleId) ?? 0) + 1);
    }
    const counts = [...perArticle.values()];
    expect(Math.max(...counts)).toBeGreaterThan(2 * Math.min(...counts));
  });

  it('keeps every view after publication, before now and within 90 days', () => {
    const published = new Map(articles.map((a) => [a.id, a.publishedAt]));
    for (const r of planSeedViews(articles, now)) {
      expect(r.viewedAt.getTime()).toBeGreaterThanOrEqual(
        published.get(r.articleId)!.getTime(),
      );
      expect(r.viewedAt.getTime()).toBeLessThan(now.getTime());
      expect(now.getTime() - r.viewedAt.getTime()).toBeLessThanOrEqual(
        90 * DAY_MS,
      );
      expect(r.visitorKey.startsWith(SEED_VIEW_KEY_PREFIX)).toBe(true);
      expect(r.visitorKey.length).toBeLessThanOrEqual(64);
    }
  });
});
