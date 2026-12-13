import { createHash } from 'crypto';

/**
 * M8 demo views: a deterministic, weighted spread of `article_views` over the time since
 * each seeded article was published (at most the last 90 days), so the writer and admin
 * charts have shape. Seeded rows are anonymous with `visitor_key = 'seed:<hex>'`, which is
 * never a real HMAC (those are 64 hex chars), so a re-run deletes exactly these rows and
 * inserts them again.
 */

export const SEED_VIEW_KEY_PREFIX = 'seed:';
const DAY_MS = 86_400_000;
const MAX_AGE_MS = 90 * DAY_MS;
/** Most views arrive in the first days after publication. */
const DECAY_DAYS = 6;

export interface SeedViewArticle {
  key: string;
  id: string;
  publishedAt: Date;
}

export interface SeedViewRow {
  articleId: string;
  viewedAt: Date;
  visitorKey: string;
}

/** mulberry32: small deterministic PRNG, seeded per article key. */
export function seededRandom(seed: string): () => number {
  let a = createHash('sha1').update(seed).digest().readUInt32LE(0);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/**
 * Views per article: a skewed popularity weight (a few articles get most of the views),
 * scaled by how long the article has been out. Times follow an exponential decay after
 * `publishedAt`, clamped to (publishedAt, now) and to the last 90 days.
 */
export function planSeedViews(
  articles: readonly SeedViewArticle[],
  now: Date,
): SeedViewRow[] {
  const rows: SeedViewRow[] = [];
  const end = now.getTime() - 60_000;
  for (const a of articles) {
    const rand = seededRandom(`views:${a.key}`);
    const start = Math.max(a.publishedAt.getTime(), now.getTime() - MAX_AGE_MS);
    if (start >= end) continue;
    const ageDays = (end - start) / DAY_MS;
    const popularity = 0.25 + 2.5 * rand() ** 2;
    const count = Math.round(
      (12 + popularity * 45) * Math.min(1, 0.35 + ageDays / 21),
    );
    for (let j = 0; j < count; j += 1) {
      const offset = -Math.log(1 - rand() * 0.999) * DECAY_DAYS * DAY_MS;
      let t = start + offset;
      if (t >= end) t = start + rand() * (end - start);
      rows.push({
        articleId: a.id,
        viewedAt: new Date(Math.floor(t)),
        visitorKey: `${SEED_VIEW_KEY_PREFIX}${createHash('sha1')
          .update(`${a.key}:${j}`)
          .digest('hex')
          .slice(0, 32)}`,
      });
    }
  }
  return rows;
}
