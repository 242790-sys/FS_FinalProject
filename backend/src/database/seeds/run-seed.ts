import 'reflect-metadata';
import { createHash } from 'crypto';
import { DataSource, EntityManager } from 'typeorm';
import { ArticleStatus } from '../../common/enums/article-status.enum';
import { hashPassword } from '../../common/security/password';
import { countWords } from '../../common/utils/html';
import { slugify } from '../../common/utils/slugify';
import { checkPasswordPolicy } from '../../common/validation/password-policy';
import { buildArticleContent } from '../../modules/articles/article-content';
import { normalizeTagList } from '../../modules/tags/tag-normalize';
import { isLocalDatabase } from '../admin/admin-rules';
import { buildDataSourceOptions } from '../data-source-options';
import { loadEnv, requireEnv } from '../load-env';
import {
  buildSeedBody,
  SEED_CATEGORIES,
  SEED_DRAFTS,
  SEED_PUBLISHED,
  SEED_WORKFLOW,
  SeedArticle,
} from './seed-content';
import {
  SEED_COMMENTS,
  SEED_LIKERS,
  SEED_NOTIFICATIONS,
} from './seed-engagement';
import { SEED_AI_MODEL_VERSION, SEED_AI_SUGGESTIONS } from './seed-ai';
import { SEED_USERS } from './seed-users';
import { planSeedViews, SEED_VIEW_KEY_PREFIX } from './seed-views';

const DAY_MS = 86_400_000;
const MIN_PUBLISHED_WORDS = 200;
/** How many seeded drafts get a second version. */
const DRAFTS_WITH_HISTORY = 2;

/** Stable UUID for a seed key, so re-running the seed updates rows instead of duplicating them. */
export function seedUuid(key: string): string {
  const h = createHash('sha1').update(`sonder-seed:${key}`).digest('hex');
  const variant = ((parseInt(h[16], 16) & 0x3) | 0x8).toString(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${variant}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

async function seedUsers(
  manager: EntityManager,
  passwordHash: string,
): Promise<Map<string, string>> {
  const ids = new Map<string, string>();
  for (const u of SEED_USERS) {
    const rows: { id: string }[] = await manager.query(
      `INSERT INTO users (name, email, password_hash, role, bio, is_active)
       VALUES ($1, $2, $3, $4, $5, true)
       ON CONFLICT (email) DO UPDATE
         SET name = EXCLUDED.name,
             password_hash = EXCLUDED.password_hash,
             role = EXCLUDED.role,
             bio = EXCLUDED.bio,
             is_active = true,
             updated_at = now()
       RETURNING id`,
      [u.name, u.email, passwordHash, u.role, u.bio],
    );
    ids.set(u.email, rows[0].id);
  }
  return ids;
}

async function seedCategories(
  manager: EntityManager,
): Promise<Map<string, string>> {
  const ids = new Map<string, string>();
  for (const c of SEED_CATEGORIES) {
    const rows: { id: string }[] = await manager.query(
      `INSERT INTO categories (name, slug, description, ai_label)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (slug) DO UPDATE
         SET name = EXCLUDED.name,
             description = EXCLUDED.description,
             ai_label = EXCLUDED.ai_label,
             updated_at = now()
       RETURNING id`,
      [c.name, c.slug, c.description, c.aiLabel],
    );
    ids.set(c.slug, rows[0].id);
  }
  return ids;
}

async function setTags(
  manager: EntityManager,
  articleId: string,
  rawTags: readonly string[],
): Promise<void> {
  const tags = normalizeTagList(rawTags);
  await manager.query('DELETE FROM article_tags WHERE article_id = $1', [
    articleId,
  ]);
  for (const tag of tags) {
    await manager.query(
      `INSERT INTO tags (name, slug) VALUES ($1, $2) ON CONFLICT (slug) DO NOTHING`,
      [tag.name, tag.slug],
    );
  }
  if (tags.length) {
    await manager.query(
      `INSERT INTO article_tags (article_id, tag_id)
       SELECT $1, t.id FROM tags t WHERE t.slug = ANY($2::text[])
       ON CONFLICT DO NOTHING`,
      [articleId, tags.map((t) => t.slug)],
    );
  }
}

interface ArticleRow {
  id: string;
  authorId: string;
  categoryId: string | null;
  title: string;
  slug: string | null;
  excerpt: string | null;
  bodyHtml: string;
  bodyText: string;
  readingMinutes: number;
  status: ArticleStatus;
  viewCount: number;
  likeCount: number;
  submittedAt: Date | null;
  approvedAt: Date | null;
  publishedAt: Date | null;
  publishedBy: string | null;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Upsert by deterministic id. Seeds set status and dates directly; they are exempt from the
 * workflow rule that only WorkflowService changes status.
 */
async function upsertArticle(
  manager: EntityManager,
  a: ArticleRow,
): Promise<void> {
  await manager.query(
    `INSERT INTO articles (id, author_id, category_id, title, slug, excerpt, body_html, body_text,
        reading_minutes, status, view_count, like_count, submitted_at, approved_at, published_at,
        published_by, deleted_at, created_at, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,NULL,$17,$18)
     ON CONFLICT (id) DO UPDATE SET
        author_id = EXCLUDED.author_id, category_id = EXCLUDED.category_id,
        title = EXCLUDED.title, slug = EXCLUDED.slug, excerpt = EXCLUDED.excerpt,
        body_html = EXCLUDED.body_html, body_text = EXCLUDED.body_text,
        reading_minutes = EXCLUDED.reading_minutes, status = EXCLUDED.status,
        view_count = EXCLUDED.view_count, like_count = EXCLUDED.like_count,
        submitted_at = EXCLUDED.submitted_at, approved_at = EXCLUDED.approved_at,
        published_at = EXCLUDED.published_at, published_by = EXCLUDED.published_by,
        deleted_at = NULL, created_at = EXCLUDED.created_at, updated_at = EXCLUDED.updated_at`,
    [
      a.id,
      a.authorId,
      a.categoryId,
      a.title,
      a.slug,
      a.excerpt,
      a.bodyHtml,
      a.bodyText,
      a.readingMinutes,
      a.status,
      a.viewCount,
      a.likeCount,
      a.submittedAt,
      a.approvedAt,
      a.publishedAt,
      a.publishedBy,
      a.createdAt,
      a.updatedAt,
    ],
  );
}

interface SeedVersion {
  reason: 'SAVE' | 'SUBMIT' | 'PUBLISH';
  status: ArticleStatus;
  createdBy: string;
  createdAt: Date;
  /** Overrides of the article's current content (older drafts). */
  title?: string;
  excerpt?: string | null;
  bodyHtml?: string;
}

/**
 * Version history for a seeded article: v1, v2, … in order, deterministic ids, inserted
 * with ON CONFLICT DO NOTHING (article_versions is append-only, so re-running never
 * rewrites history). `current_version` is raised to at least the last seeded number.
 * Returns the last seeded version number.
 */
async function seedVersions(
  manager: EntityManager,
  article: Pick<
    ArticleRow,
    'id' | 'title' | 'excerpt' | 'bodyHtml' | 'categoryId'
  >,
  rawTags: readonly string[],
  versions: readonly SeedVersion[],
): Promise<number> {
  const tagSlugs = normalizeTagList(rawTags)
    .map((t) => t.slug)
    .sort();
  for (const [i, v] of versions.entries()) {
    const n = i + 1;
    await manager.query(
      `INSERT INTO article_versions (id, article_id, version_number, title, excerpt, body_html,
          category_id, tag_slugs, status_at_save, reason, restored_from, created_by, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NULL, $11, $12)
       ON CONFLICT DO NOTHING`,
      [
        seedUuid(`version:${article.id}:${n}`),
        article.id,
        n,
        v.title ?? article.title,
        v.excerpt !== undefined ? v.excerpt : article.excerpt,
        v.bodyHtml ?? article.bodyHtml,
        article.categoryId,
        tagSlugs,
        v.status,
        v.reason,
        v.createdBy,
        v.createdAt,
      ],
    );
  }
  await manager.query(
    `UPDATE articles SET current_version = GREATEST(current_version, $2) WHERE id = $1`,
    [article.id, versions.length],
  );
  return versions.length;
}

function requireId(
  map: Map<string, string>,
  key: string,
  what: string,
): string {
  const id = map.get(key);
  if (!id) throw new Error(`Seed refers to unknown ${what} "${key}".`);
  return id;
}

async function seedArticles(
  manager: EntityManager,
  users: Map<string, string>,
  categories: Map<string, string>,
): Promise<{ published: number; drafts: number }> {
  const now = Date.now();
  const editors = ['editor1@sonder.test', 'editor2@sonder.test'].map((e) =>
    requireId(users, e, 'user'),
  );

  for (const [i, s] of SEED_PUBLISHED.entries()) {
    const content = buildArticleContent(buildSeedBody(s, i));
    const words = countWords(content.bodyText);
    if (words < MIN_PUBLISHED_WORDS) {
      throw new Error(`Seed article "${s.key}" has only ${words} words.`);
    }
    // Spread over the last ~60 days: newest first in the list order.
    const publishedAt = new Date(
      now - (1 + i * 2) * DAY_MS - (i % 5) * 3_600_000,
    );
    const row: ArticleRow = {
      id: seedUuid(`article:${s.key}`),
      authorId: requireId(users, s.writer, 'user'),
      categoryId: requireId(categories, s.category, 'category'),
      title: s.title,
      slug: slugify(s.title, 180),
      excerpt: s.excerpt,
      ...content,
      status: ArticleStatus.PUBLISHED,
      viewCount: 40 + ((i * 137) % 900),
      likeCount: (i * 11) % 60,
      submittedAt: new Date(publishedAt.getTime() - 2 * DAY_MS),
      approvedAt: new Date(publishedAt.getTime() - 0.5 * DAY_MS),
      publishedAt,
      publishedBy: editors[i % editors.length],
      createdAt: new Date(publishedAt.getTime() - 4 * DAY_MS),
      updatedAt: publishedAt,
    };
    await upsertArticle(manager, row);
    await setTags(manager, row.id, s.tags);
    // v1 created, v2 submitted, v3 published.
    await seedVersions(manager, row, s.tags, [
      {
        reason: 'SAVE',
        status: ArticleStatus.DRAFT,
        createdBy: row.authorId,
        createdAt: row.createdAt,
      },
      {
        reason: 'SUBMIT',
        status: ArticleStatus.UNDER_REVIEW,
        createdBy: row.authorId,
        createdAt: row.submittedAt!,
      },
      {
        reason: 'PUBLISH',
        status: ArticleStatus.PUBLISHED,
        createdBy: row.publishedBy!,
        createdAt: publishedAt,
      },
    ]);
  }

  for (const [i, s] of SEED_DRAFTS.entries()) {
    const content = buildArticleContent(draftBody(s));
    const updatedAt = new Date(now - (i + 1) * 3_600_000);
    const row: ArticleRow = {
      id: seedUuid(`article:${s.key}`),
      authorId: requireId(users, s.writer, 'user'),
      categoryId: s.category
        ? requireId(categories, s.category, 'category')
        : null,
      title: s.title,
      slug: null,
      excerpt: s.excerpt,
      ...content,
      status: ArticleStatus.DRAFT,
      viewCount: 0,
      likeCount: 0,
      submittedAt: null,
      approvedAt: null,
      publishedAt: null,
      publishedBy: null,
      createdAt: new Date(updatedAt.getTime() - DAY_MS),
      updatedAt,
    };
    await upsertArticle(manager, row);
    await setTags(manager, row.id, s.tags);
    // Every draft has v1; the first two were edited once more (v1 = an earlier, shorter
    // version with a working title, so the history screen has something to compare).
    const created = {
      reason: 'SAVE' as const,
      status: ArticleStatus.DRAFT,
      createdBy: row.authorId,
    };
    await seedVersions(
      manager,
      row,
      s.tags,
      i < DRAFTS_WITH_HISTORY
        ? [
            {
              ...created,
              createdAt: row.createdAt,
              title: `${s.title} (working title)`,
              excerpt: null,
              bodyHtml: '',
            },
            { ...created, createdAt: updatedAt },
          ]
        : [{ ...created, createdAt: row.createdAt }],
    );
  }
  return { published: SEED_PUBLISHED.length, drafts: SEED_DRAFTS.length };
}

/** Decision recorded for each seeded workflow status (UNDER_REVIEW has none). */
const SEED_DECISION: Record<string, string | undefined> = {
  CHANGES_REQUESTED: 'CHANGES_REQUESTED',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
};

/**
 * Articles in UNDER_REVIEW / CHANGES_REQUESTED / APPROVED / REJECTED, with their
 * article_reviews row (deterministic id) and, for one queued article, a REVIEW_STARTED log
 * so "Being reviewed by …" has data. Idempotent. Reviews and versions are append-only
 * (DB trigger), so existing rows are left alone (ON CONFLICT DO NOTHING); a review row
 * seeded before M4 keeps version_number 0 — recreate the database to refresh it.
 */
async function seedWorkflow(
  manager: EntityManager,
  users: Map<string, string>,
  categories: Map<string, string>,
): Promise<number> {
  const now = Date.now();
  const offset = SEED_PUBLISHED.length + SEED_DRAFTS.length;
  for (const [i, s] of SEED_WORKFLOW.entries()) {
    const id = seedUuid(`article:${s.key}`);
    const content = buildArticleContent(buildSeedBody(s, offset + i));
    const words = countWords(content.bodyText);
    if (words < MIN_PUBLISHED_WORDS) {
      throw new Error(`Seed article "${s.key}" has only ${words} words.`);
    }
    const submittedAt = new Date(now - s.submittedHoursAgo * 3_600_000);
    const decidedAt = new Date(submittedAt.getTime() + 20 * 3_600_000);
    const decision = SEED_DECISION[s.status];
    const status = s.status as ArticleStatus;
    const row: ArticleRow = {
      id,
      authorId: requireId(users, s.writer, 'user'),
      categoryId: requireId(categories, s.category, 'category'),
      title: s.title,
      slug: null,
      excerpt: s.excerpt,
      ...content,
      status,
      viewCount: 0,
      likeCount: 0,
      submittedAt,
      approvedAt: status === ArticleStatus.APPROVED ? decidedAt : null,
      publishedAt: null,
      publishedBy: null,
      createdAt: new Date(submittedAt.getTime() - 2 * DAY_MS),
      updatedAt: decision ? decidedAt : submittedAt,
    };
    await upsertArticle(manager, row);
    await setTags(manager, id, s.tags);
    // v1 created, v2 submitted: the version every seeded review refers to.
    const reviewedVersion = await seedVersions(manager, row, s.tags, [
      {
        reason: 'SAVE',
        status: ArticleStatus.DRAFT,
        createdBy: row.authorId,
        createdAt: row.createdAt,
      },
      {
        reason: 'SUBMIT',
        status: ArticleStatus.UNDER_REVIEW,
        createdBy: row.authorId,
        createdAt: submittedAt,
      },
    ]);

    if (decision) {
      const reviewer = requireId(users, s.editor ?? '', 'user');
      await manager.query(
        `INSERT INTO article_reviews (id, article_id, reviewer_id, version_number, decision, feedback, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (id) DO NOTHING`,
        [
          seedUuid(`review:${s.key}`),
          id,
          reviewer,
          reviewedVersion,
          decision,
          s.feedback ?? null,
          decidedAt,
        ],
      );
    } else if (s.editor) {
      const reviewer = requireId(users, s.editor, 'user');
      await manager.query(
        `INSERT INTO activity_logs (actor_id, action, entity_type, entity_id, metadata, created_at)
         SELECT $1, 'REVIEW_STARTED', 'ARTICLE', $2, $3::jsonb, $4
          WHERE NOT EXISTS (SELECT 1 FROM activity_logs
                             WHERE action = 'REVIEW_STARTED' AND entity_id = $2 AND actor_id = $1)`,
        [
          reviewer,
          id,
          JSON.stringify({ reviewer_id: reviewer, title: s.title, seed: true }),
          new Date(submittedAt.getTime() + 3_600_000),
        ],
      );
    }
  }
  return SEED_WORKFLOW.length;
}

interface SeedArticleRef {
  id: string;
  title: string;
  slug: string | null;
  author_id: string;
  published_at: Date | null;
  submitted_at: Date | null;
}

async function articleRefs(
  manager: EntityManager,
): Promise<Map<string, SeedArticleRef>> {
  const keys = [...SEED_PUBLISHED, ...SEED_DRAFTS, ...SEED_WORKFLOW].map(
    (a) => a.key,
  );
  const rows: SeedArticleRef[] = await manager.query(
    `SELECT id, title, slug, author_id, published_at, submitted_at
       FROM articles WHERE id = ANY($1::uuid[])`,
    [keys.map((k) => seedUuid(`article:${k}`))],
  );
  const byId = new Map(rows.map((r) => [r.id, r]));
  const out = new Map<string, SeedArticleRef>();
  for (const k of keys) {
    const row = byId.get(seedUuid(`article:${k}`));
    if (row) out.set(k, row);
  }
  return out;
}

/**
 * M5: comments (replies, one hidden), an editorial feedback thread, likes and sample
 * notifications, all with deterministic ids. Comments are reset to their seeded body and
 * state; likes and notifications are inserted once (ON CONFLICT DO NOTHING, so read state
 * survives a re-run). Finally like_count and comment_count are recomputed from the rows
 * (VISIBLE PUBLIC comments only), so the counters always match the data.
 */
async function seedEngagement(
  manager: EntityManager,
  users: Map<string, string>,
): Promise<{ comments: number; likes: number; notifications: number }> {
  const articles = await articleRefs(manager);
  const article = (key: string) => {
    const a = articles.get(key);
    if (!a) throw new Error(`Seed refers to unknown article "${key}".`);
    return a;
  };

  for (const c of SEED_COMMENTS) {
    const a = article(c.article);
    const base = c.type === 'EDITORIAL' ? a.submitted_at : a.published_at;
    if (!base) throw new Error(`Seed comment "${c.key}" has no base date.`);
    const createdAt = new Date(
      new Date(base).getTime() + c.hoursAfter * 3_600_000,
    );
    const moderator = c.hiddenBy ? requireId(users, c.hiddenBy, 'user') : null;
    await manager.query(
      `INSERT INTO comments (id, article_id, author_id, parent_id, type, body, state,
          moderated_by, moderated_at, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $10)
       ON CONFLICT (id) DO UPDATE SET
          body = EXCLUDED.body, state = EXCLUDED.state,
          moderated_by = EXCLUDED.moderated_by, moderated_at = EXCLUDED.moderated_at,
          created_at = EXCLUDED.created_at, updated_at = EXCLUDED.updated_at`,
      [
        seedUuid(`comment:${c.key}`),
        a.id,
        requireId(users, c.author, 'user'),
        c.parent ? seedUuid(`comment:${c.parent}`) : null,
        c.type ?? 'PUBLIC',
        c.body,
        moderator ? 'HIDDEN' : 'VISIBLE',
        moderator,
        moderator ? new Date(createdAt.getTime() + 3_600_000) : null,
        createdAt,
      ],
    );
  }

  // Likes: a deterministic spread over published articles, never by the article's author.
  let likes = 0;
  for (const [i, s] of SEED_PUBLISHED.entries()) {
    const a = article(s.key);
    for (const [j, email] of SEED_LIKERS.entries()) {
      const userId = requireId(users, email, 'user');
      if (userId === a.author_id || (i * 7 + j * 3) % 4 !== 0) continue;
      const likedAt = new Date(
        new Date(a.published_at ?? Date.now()).getTime() + (j + 1) * 3_600_000,
      );
      await manager.query(
        `INSERT INTO article_likes (article_id, user_id, created_at)
         VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
        [a.id, userId, likedAt],
      );
      likes += 1;
    }
  }

  const now = Date.now();
  for (const n of SEED_NOTIFICATIONS) {
    const a = article(n.article);
    const link =
      n.link === 'article'
        ? `/article/${a.slug}`
        : n.link === 'review'
          ? `/editor/review/${a.id}`
          : `/write/${a.id}`;
    const createdAt = new Date(now - n.hoursAgo * 3_600_000);
    await manager.query(
      `INSERT INTO notifications (id, recipient_id, type, title, link, article_id, read_at, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (id) DO NOTHING`,
      [
        seedUuid(`notification:${n.key}`),
        requireId(users, n.recipient, 'user'),
        n.type,
        `${n.prefix}${a.title}`.slice(0, 140),
        link,
        a.id,
        n.read ? new Date(createdAt.getTime() + 1_800_000) : null,
        createdAt,
      ],
    );
  }

  await manager.query(
    `UPDATE articles a SET
        like_count = (SELECT count(*) FROM article_likes l WHERE l.article_id = a.id),
        comment_count = (SELECT count(*) FROM comments c
                          WHERE c.article_id = a.id AND c.type = 'PUBLIC' AND c.state = 'VISIBLE')`,
  );
  return {
    comments: SEED_COMMENTS.length,
    likes,
    notifications: SEED_NOTIFICATIONS.length,
  };
}

/**
 * M6: ai_suggestions on submitted seed articles (deterministic ids, upserted), requested by
 * the author, with `final_category_label` = the article's category ai_label, so the admin
 * AI metrics page has acceptance and agreement numbers.
 */
async function seedAiSuggestions(manager: EntityManager): Promise<number> {
  const articles = await articleRefs(manager);
  for (const s of SEED_AI_SUGGESTIONS) {
    const a = articles.get(s.article);
    if (!a || !a.submitted_at) {
      throw new Error(
        `Seed AI suggestion "${s.key}" needs a submitted article.`,
      );
    }
    const label: { ai_label: string | null }[] = await manager.query(
      `SELECT c.ai_label FROM articles a JOIN categories c ON c.id = a.category_id WHERE a.id = $1`,
      [a.id],
    );
    const createdAt = new Date(
      new Date(a.submitted_at).getTime() - s.hoursBeforeSubmit * 3_600_000,
    );
    await manager.query(
      `INSERT INTO ai_suggestions (id, article_id, requested_by, model_version, suggested_category,
          category_confidence, alternative_categories, suggested_tags, accepted_category,
          accepted_tags, final_category_label, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10, $11, $12)
       ON CONFLICT (id) DO UPDATE SET
          model_version = EXCLUDED.model_version, suggested_category = EXCLUDED.suggested_category,
          category_confidence = EXCLUDED.category_confidence,
          alternative_categories = EXCLUDED.alternative_categories,
          suggested_tags = EXCLUDED.suggested_tags, accepted_category = EXCLUDED.accepted_category,
          accepted_tags = EXCLUDED.accepted_tags,
          final_category_label = EXCLUDED.final_category_label, created_at = EXCLUDED.created_at`,
      [
        seedUuid(`ai-suggestion:${s.key}`),
        a.id,
        a.author_id,
        SEED_AI_MODEL_VERSION,
        s.suggested,
        s.confidence,
        JSON.stringify(s.alternatives),
        s.tags,
        s.acceptedCategory,
        s.acceptedTags,
        label[0]?.ai_label ?? null,
        createdAt,
      ],
    );
  }
  return SEED_AI_SUGGESTIONS.length;
}

/**
 * M8: `article_views` for the seeded published articles (deterministic plan in
 * seed-views.ts), replacing earlier seeded rows (visitor_key 'seed:…') and leaving real
 * views alone; then `view_count` of those articles is recomputed from the rows.
 */
async function seedViews(manager: EntityManager): Promise<number> {
  const articles = await articleRefs(manager);
  const targets = SEED_PUBLISHED.flatMap((s) => {
    const a = articles.get(s.key);
    return a?.published_at
      ? [{ key: s.key, id: a.id, publishedAt: new Date(a.published_at) }]
      : [];
  });
  const ids = targets.map((t) => t.id);
  await manager.query(
    `DELETE FROM article_views WHERE article_id = ANY($1::uuid[]) AND visitor_key LIKE $2`,
    [ids, `${SEED_VIEW_KEY_PREFIX}%`],
  );
  const rows = planSeedViews(targets, new Date());
  const BATCH = 1000;
  for (let i = 0; i < rows.length; i += BATCH) {
    const batch = rows.slice(i, i + BATCH);
    await manager.query(
      `INSERT INTO article_views (article_id, visitor_key, viewed_at)
       SELECT * FROM unnest($1::uuid[], $2::varchar[], $3::timestamptz[])`,
      [
        batch.map((r) => r.articleId),
        batch.map((r) => r.visitorKey),
        batch.map((r) => r.viewedAt.toISOString()),
      ],
    );
  }
  await manager.query(
    `UPDATE articles a
        SET view_count = (SELECT count(*) FROM article_views v WHERE v.article_id = a.id)
      WHERE a.id = ANY($1::uuid[])`,
    [ids],
  );
  return rows.length;
}

/**
 * M8: workflow activity-log entries for seeded articles (submitted, decided, published), so
 * the editor dashboard's "recent activity" and time-in-review have data. Insert-only
 * (activity_logs is append-only); skipped when the same seeded entry already exists.
 */
async function seedWorkflowActivity(
  manager: EntityManager,
  users: Map<string, string>,
): Promise<number> {
  const articles = await articleRefs(manager);
  const entries: {
    actorId: string;
    action: string;
    article: SeedArticleRef;
    from: string;
    to: string;
    at: Date;
  }[] = [];
  const decisionLog: Record<string, string> = {
    APPROVED: 'ARTICLE_APPROVED',
    CHANGES_REQUESTED: 'ARTICLE_CHANGES_REQUESTED',
    REJECTED: 'ARTICLE_REJECTED',
  };
  for (const s of SEED_WORKFLOW) {
    const a = articles.get(s.key);
    if (!a?.submitted_at) continue;
    const submittedAt = new Date(a.submitted_at);
    entries.push({
      actorId: a.author_id,
      action: 'ARTICLE_SUBMITTED',
      article: a,
      from: 'DRAFT',
      to: 'UNDER_REVIEW',
      at: submittedAt,
    });
    const log = decisionLog[s.status];
    if (log && s.editor) {
      entries.push({
        actorId: requireId(users, s.editor, 'user'),
        action: log,
        article: a,
        from: 'UNDER_REVIEW',
        to: s.status,
        // Same decision time as the seeded article_reviews row (seedWorkflow).
        at: new Date(submittedAt.getTime() + 20 * 3_600_000),
      });
    }
  }
  const published: { id: string; published_by: string | null }[] =
    await manager.query(
      `SELECT id, published_by FROM articles WHERE id = ANY($1::uuid[])`,
      [SEED_PUBLISHED.map((s) => seedUuid(`article:${s.key}`))],
    );
  const publisher = new Map(published.map((p) => [p.id, p.published_by]));
  for (const s of SEED_PUBLISHED) {
    const a = articles.get(s.key);
    const by = a ? publisher.get(a.id) : null;
    if (!a?.published_at || !by) continue;
    entries.push({
      actorId: by,
      action: 'ARTICLE_PUBLISHED',
      article: a,
      from: 'APPROVED',
      to: 'PUBLISHED',
      at: new Date(a.published_at),
    });
  }
  for (const e of entries) {
    await manager.query(
      `INSERT INTO activity_logs (actor_id, action, entity_type, entity_id, metadata, created_at)
       SELECT $1::uuid, $2::varchar, 'ARTICLE', $3::uuid, $4::jsonb, $5::timestamptz
        WHERE NOT EXISTS (SELECT 1 FROM activity_logs
                           WHERE action = $2::varchar AND entity_id = $3::uuid
                             AND metadata->>'seed' = 'true')`,
      [
        e.actorId,
        e.action,
        e.article.id,
        JSON.stringify({
          from: e.from,
          to: e.to,
          title: e.article.title,
          seed: true,
        }),
        e.at,
      ],
    );
  }
  return entries.length;
}

function draftBody(s: SeedArticle): string {
  return s.lede
    ? `<p>${s.lede.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</p>`
    : '';
}

/**
 * Idempotent seed: users (by email), categories (by slug), articles (by deterministic id)
 * and their tags. Safe to run repeatedly.
 * Usage: npm run seed   (DB_TARGET=test to seed DATABASE_URL_TEST)
 */
async function main(): Promise<void> {
  loadEnv();
  const url =
    process.env.DB_TARGET === 'test'
      ? requireEnv('DATABASE_URL_TEST')
      : requireEnv('DATABASE_URL');
  // Demo accounts share one known password: never put them on a hosted database.
  if (!isLocalDatabase(url)) {
    throw new Error(
      'The demo seed only runs against a database on this computer. For a hosted database, use npm run admin:create.',
    );
  }
  const password = requireEnv('SEED_PASSWORD');
  const problems = checkPasswordPolicy(password);
  if (problems.length) {
    throw new Error(
      `SEED_PASSWORD does not meet the password policy: ${problems.join(' ')}`,
    );
  }

  const dataSource = new DataSource(buildDataSourceOptions(url));
  await dataSource.initialize();
  try {
    const passwordHash = await hashPassword(password);
    const counts = await dataSource.transaction(async (manager) => {
      const users = await seedUsers(manager, passwordHash);
      const categories = await seedCategories(manager);
      const articles = await seedArticles(manager, users, categories);
      const workflow = await seedWorkflow(manager, users, categories);
      const engagement = await seedEngagement(manager, users);
      const aiSuggestions = await seedAiSuggestions(manager);
      const views = await seedViews(manager);
      const workflowLogs = await seedWorkflowActivity(manager, users);
      return {
        ...articles,
        workflow,
        engagement,
        aiSuggestions,
        views,
        workflowLogs,
      };
    });
    console.log(`Seeded ${SEED_USERS.length} users:`);
    for (const u of SEED_USERS) console.log(`  ${u.role.padEnd(6)} ${u.email}`);
    console.log(`Seeded ${SEED_CATEGORIES.length} categories.`);
    console.log(
      `Seeded ${counts.published} published articles and ${counts.drafts} drafts.`,
    );
    console.log(
      `Seeded ${counts.workflow} articles in review / changes requested / approved / rejected.`,
    );
    console.log(
      `Seeded ${counts.engagement.comments} comments, ${counts.engagement.likes} likes and ${counts.engagement.notifications} notifications (counters recomputed).`,
    );
    console.log(
      `Seeded ${counts.aiSuggestions} AI suggestions (some accepted, some not).`,
    );
    console.log(
      `Seeded ${counts.views} article views over the last 90 days (view_count synced) and ${counts.workflowLogs} workflow activity entries.`,
    );
  } finally {
    await dataSource.destroy();
  }
}

if (require.main === module) {
  main().catch((error: unknown) => {
    console.error(
      'Seed failed:',
      error instanceof Error ? error.message : error,
    );
    process.exit(1);
  });
}
