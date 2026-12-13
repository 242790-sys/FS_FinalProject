import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { AuthUser } from '../../common/interfaces/auth-user.interface';
import { AppConfig } from '../../config/configuration';
import { ActivityAction } from '../activity-logs/activity-log.constants';
import {
  AnalyticsRange,
  DAY_MS,
  dateKey,
  dayKeys,
  fillBuckets,
  resolveRange,
  ResolvedRange,
  toCount,
  weekKeys,
} from './analytics-range';
import {
  AdminAnalyticsDto,
  EditorActivityDto,
  EditorAnalyticsDto,
  WriterAnalyticsDto,
  WriterArticleStatsDto,
  WriterTotalsDto,
} from './dto/analytics.dto';
import { TtlCache } from './ttl-cache';

/** Workflow events listed under "recent editorial activity". */
const WORKFLOW_ACTIONS: readonly string[] = [
  ActivityAction.ARTICLE_SUBMITTED,
  ActivityAction.REVIEW_STARTED,
  ActivityAction.ARTICLE_APPROVED,
  ActivityAction.ARTICLE_CHANGES_REQUESTED,
  ActivityAction.ARTICLE_REJECTED,
  ActivityAction.ARTICLE_PUBLISHED,
  ActivityAction.ARTICLE_REOPENED,
];

const TOP_CATEGORIES = 8;
const RECENT_ACTIVITY = 10;

/** Visible public comments only: hidden/removed comments and editorial feedback never count. */
const COUNTED_COMMENT = `c.type = 'PUBLIC' AND c.state = 'VISIBLE'`;

/** ISO-week buckets in UTC between $1 (from) and $2 (exclusive to). */
const WEEKS_CTE = `weeks AS (
  SELECT generate_series(
    date_trunc('week', $1::timestamptz AT TIME ZONE 'UTC'),
    date_trunc('week', ($2::timestamptz AT TIME ZONE 'UTC') - interval '1 microsecond'),
    interval '1 week') AS week
)`;

const wk = (column: string) =>
  `date_trunc('week', ${column} AT TIME ZONE 'UTC')`;

type Row = Record<string, unknown>;

type EditorShared = Omit<EditorAnalyticsDto, 'myDecisions'>;

/**
 * Read-only dashboard aggregates (FR-10, docs/04 §11). Raw parameterised SQL; every date
 * bucket is UTC (days, ISO weeks starting Monday) and empty buckets come back as 0.
 * Soft-deleted articles are excluded everywhere. Editor/admin aggregates are cached per
 * range for ANALYTICS_CACHE_TTL_MS (default 60 s); writer data is per user and not cached.
 */
@Injectable()
export class AnalyticsService {
  private readonly editorCache: TtlCache<EditorShared>;
  private readonly adminCache: TtlCache<AdminAnalyticsDto>;

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    config: ConfigService<AppConfig, true>,
  ) {
    const ttl = config.get('analytics', { infer: true }).cacheTtlMs;
    this.editorCache = new TtlCache(ttl);
    this.adminCache = new TtlCache(ttl);
  }

  // ---------------------------------------------------------------- writer

  async writer(
    user: AuthUser,
    range: AnalyticsRange,
    now = new Date(),
  ): Promise<WriterAnalyticsDto> {
    const r = resolveRange(range, now);
    const [totalsRows, dayRows, articleRows] = await Promise.all([
      this.dataSource.query<Row[]>(
        `WITH mine AS (
           SELECT id FROM articles WHERE author_id = $1 AND deleted_at IS NULL
         ),
         v AS (
           -- Per-article LATERAL counts: one (article_id, viewed_at) index range scan per
           -- article instead of a scan of every view in the range (M9 EXPLAIN check).
           SELECT COALESCE(sum(x.cur), 0) AS cur, COALESCE(sum(x.prev), 0) AS prev
             FROM mine m
             CROSS JOIN LATERAL (
               SELECT count(*) FILTER (WHERE viewed_at >= $2) AS cur,
                      count(*) FILTER (WHERE viewed_at < $2)  AS prev
                 FROM article_views
                WHERE article_id = m.id
                  AND viewed_at >= $4::timestamptz AND viewed_at < $3::timestamptz
             ) x
         ),
         c AS (
           SELECT count(*) FILTER (WHERE c.created_at >= $2) AS cur,
                  count(*) FILTER (WHERE c.created_at < $2)  AS prev
             FROM comments c
            WHERE c.article_id IN (SELECT id FROM mine) AND ${COUNTED_COMMENT}
              AND c.created_at >= $4::timestamptz AND c.created_at < $3::timestamptz
         ),
         l AS (
           SELECT count(*) FILTER (WHERE created_at >= $2) AS cur,
                  count(*) FILTER (WHERE created_at < $2)  AS prev
             FROM article_likes
            WHERE article_id IN (SELECT id FROM mine)
              AND created_at >= $4::timestamptz AND created_at < $3::timestamptz
         ),
         p AS (
           SELECT count(*) FILTER (WHERE published_at >= $2) AS cur,
                  count(*) FILTER (WHERE published_at < $2)  AS prev
             FROM articles
            WHERE author_id = $1 AND deleted_at IS NULL AND status = 'PUBLISHED'
              AND published_at >= $4::timestamptz AND published_at < $3::timestamptz
         )
         SELECT v.cur AS views, v.prev AS prev_views,
                c.cur AS comments, c.prev AS prev_comments,
                l.cur AS likes, l.prev AS prev_likes,
                p.cur AS published, p.prev AS prev_published
           FROM v, c, l, p`,
        [user.id, iso(r.from), iso(r.to), iso(r.previousFrom)],
      ),
      this.dataSource.query<Row[]>(
        `WITH days AS (
           SELECT generate_series(
             $2::timestamptz AT TIME ZONE 'UTC',
             ($3::timestamptz AT TIME ZONE 'UTC') - interval '1 day',
             interval '1 day') AS day
         ),
         counts AS (
           -- LATERAL per article so each uses the (article_id, viewed_at) index.
           SELECT x.day, sum(x.n) AS n
             FROM articles a
             CROSS JOIN LATERAL (
               SELECT date_trunc('day', v.viewed_at AT TIME ZONE 'UTC') AS day, count(*) AS n
                 FROM article_views v
                WHERE v.article_id = a.id
                  AND v.viewed_at >= $2::timestamptz AND v.viewed_at < $3::timestamptz
                GROUP BY 1
             ) x
            WHERE a.author_id = $1 AND a.deleted_at IS NULL
            GROUP BY x.day
         )
         SELECT to_char(d.day, 'YYYY-MM-DD') AS bucket, COALESCE(c.n, 0) AS views
           FROM days d LEFT JOIN counts c ON c.day = d.day
          ORDER BY d.day`,
        [user.id, iso(r.from), iso(r.to)],
      ),
      this.dataSource.query<Row[]>(
        `SELECT a.id, a.title, a.slug, a.status, a.published_at, a.view_count AS total_views,
                (SELECT count(*) FROM article_views v
                  WHERE v.article_id = a.id
                    AND v.viewed_at >= $2::timestamptz AND v.viewed_at < $3::timestamptz) AS views,
                (SELECT count(*) FROM comments c
                  WHERE c.article_id = a.id AND ${COUNTED_COMMENT}
                    AND c.created_at >= $2::timestamptz AND c.created_at < $3::timestamptz) AS comments,
                (SELECT count(*) FROM article_likes l
                  WHERE l.article_id = a.id
                    AND l.created_at >= $2::timestamptz AND l.created_at < $3::timestamptz) AS likes
           FROM articles a
          WHERE a.author_id = $1 AND a.status = 'PUBLISHED' AND a.deleted_at IS NULL
          ORDER BY views DESC, a.view_count DESC, a.published_at DESC`,
        [user.id, iso(r.from), iso(r.to)],
      ),
    ]);

    const t = totalsRows[0] ?? {};
    const totals: WriterTotalsDto = {
      views: toCount(t.views),
      comments: toCount(t.comments),
      likes: toCount(t.likes),
      published: toCount(t.published),
    };
    const previousTotals: WriterTotalsDto = {
      views: toCount(t.prev_views),
      comments: toCount(t.prev_comments),
      likes: toCount(t.prev_likes),
      published: toCount(t.prev_published),
    };
    const articles: WriterArticleStatsDto[] = articleRows.map((a) => ({
      id: a.id as string,
      title: a.title as string,
      slug: (a.slug as string | null) ?? null,
      status: a.status as string,
      publishedAt: toIso(a.published_at),
      views: toCount(a.views),
      comments: toCount(a.comments),
      likes: toCount(a.likes),
      totalViews: toCount(a.total_views),
    }));
    // Rows are already ordered by in-range views, then all-time views.
    const top = articles[0];

    return {
      range,
      ...bounds(r),
      totals,
      previousTotals,
      viewsPerDay: fillBuckets(dayKeys(r.from, r.to), dayRows, ['views']).map(
        (b) => ({ date: b.key, views: b.views }),
      ),
      articles,
      mostPopular: top
        ? { id: top.id, title: top.title, slug: top.slug, views: top.views }
        : null,
    };
  }

  // ---------------------------------------------------------------- editor

  async editor(
    user: AuthUser,
    range: AnalyticsRange,
    now = new Date(),
  ): Promise<EditorAnalyticsDto> {
    const r = resolveRange(range, now);
    const [shared, mine] = await Promise.all([
      this.editorCache.get(`${range}:${dateKey(r.from)}`, () =>
        this.editorShared(r),
      ),
      this.dataSource.query<Row[]>(
        `SELECT count(*) AS n
           FROM article_reviews r
           JOIN articles a ON a.id = r.article_id AND a.deleted_at IS NULL
          WHERE r.reviewer_id = $1
            AND r.created_at >= $2::timestamptz AND r.created_at < $3::timestamptz`,
        [user.id, iso(r.from), iso(r.to)],
      ),
    ]);
    return { ...shared, myDecisions: toCount(mine[0]?.n) };
  }

  private async editorShared(r: ResolvedRange): Promise<EditorShared> {
    const [snapshot, weekRows, activityRows] = await Promise.all([
      // Time in review = decision time − the latest submission before it (the
      // ARTICLE_SUBMITTED log; articles.submitted_at as a fallback for seeded rows).
      this.dataSource.query<Row[]>(
        `WITH decided AS (
           SELECT r.created_at AS decided_at,
                  COALESCE(
                    (SELECT max(l.created_at) FROM activity_logs l
                      WHERE l.entity_type = 'ARTICLE' AND l.entity_id = r.article_id
                        AND l.action = 'ARTICLE_SUBMITTED' AND l.created_at <= r.created_at),
                    CASE WHEN a.submitted_at <= r.created_at THEN a.submitted_at END
                  ) AS submitted_at
             FROM article_reviews r
             JOIN articles a ON a.id = r.article_id AND a.deleted_at IS NULL
            WHERE r.created_at >= $1::timestamptz AND r.created_at < $2::timestamptz
         )
         SELECT
           (SELECT count(*) FROM articles
             WHERE status = 'UNDER_REVIEW' AND deleted_at IS NULL) AS pending,
           (SELECT count(*) FROM articles
             WHERE status = 'APPROVED' AND deleted_at IS NULL) AS awaiting,
           (SELECT avg(extract(epoch FROM decided_at - submitted_at)) / 3600
              FROM decided WHERE submitted_at IS NOT NULL) AS avg_hours`,
        [iso(r.from), iso(r.to)],
      ),
      this.dataSource.query<Row[]>(
        `WITH ${WEEKS_CTE},
         counts AS (
           SELECT ${wk('r.created_at')} AS week,
                  count(*) FILTER (WHERE r.decision = 'APPROVED')          AS approved,
                  count(*) FILTER (WHERE r.decision = 'CHANGES_REQUESTED') AS changes_requested,
                  count(*) FILTER (WHERE r.decision = 'REJECTED')          AS rejected
             FROM article_reviews r
             JOIN articles a ON a.id = r.article_id AND a.deleted_at IS NULL
            WHERE r.created_at >= $1::timestamptz AND r.created_at < $2::timestamptz
            GROUP BY 1
         )
         SELECT to_char(w.week, 'YYYY-MM-DD') AS bucket,
                c.approved, c.changes_requested, c.rejected
           FROM weeks w LEFT JOIN counts c ON c.week = w.week
          ORDER BY w.week`,
        [iso(r.from), iso(r.to)],
      ),
      this.dataSource.query<Row[]>(
        `SELECT l.created_at, l.action, u.id AS actor_id, u.name AS actor_name,
                a.id AS article_id, a.title
           FROM activity_logs l
           JOIN users u ON u.id = l.actor_id
           JOIN articles a ON a.id = l.entity_id AND a.deleted_at IS NULL
          WHERE l.entity_type = 'ARTICLE' AND l.action = ANY($1::text[])
          ORDER BY l.created_at DESC, l.id DESC
          LIMIT ${RECENT_ACTIVITY}`,
        [WORKFLOW_ACTIONS],
      ),
    ]);

    const s = snapshot[0] ?? {};
    const avg =
      s.avg_hours === null || s.avg_hours === undefined
        ? null
        : Math.round(toCount(s.avg_hours) * 10) / 10;
    const recentActivity: EditorActivityDto[] = activityRows.map((a) => ({
      at: toIso(a.created_at) ?? '',
      actor: { id: a.actor_id as string, name: a.actor_name as string },
      action: a.action as string,
      article: { id: a.article_id as string, title: a.title as string },
    }));

    return {
      range: r.range,
      ...bounds(r),
      pendingReviews: toCount(s.pending),
      awaitingPublish: toCount(s.awaiting),
      avgTimeInReviewHours: avg,
      decisionsPerWeek: fillBuckets(weekKeys(r.from, r.to), weekRows, [
        'approved',
        'changes_requested',
        'rejected',
      ]).map((b) => ({
        week: b.key,
        approved: b.approved,
        changesRequested: b.changes_requested,
        rejected: b.rejected,
      })),
      recentActivity,
    };
  }

  // ---------------------------------------------------------------- admin

  admin(range: AnalyticsRange, now = new Date()): Promise<AdminAnalyticsDto> {
    const r = resolveRange(range, now);
    return this.adminCache.get(`${range}:${dateKey(r.from)}`, () =>
      this.adminUncached(r),
    );
  }

  private async adminUncached(r: ResolvedRange): Promise<AdminAnalyticsDto> {
    const params = [iso(r.from), iso(r.to)];
    const [roleRows, statusRows, weekRows, categoryRows, totalRows] =
      await Promise.all([
        this.dataSource.query<Row[]>(
          `SELECT r.role::text AS role, count(u.id) AS count
             FROM unnest(enum_range(NULL::user_role)) AS r(role)
             LEFT JOIN users u ON u.role = r.role
            GROUP BY r.role ORDER BY r.role`,
        ),
        this.dataSource.query<Row[]>(
          `SELECT s.status::text AS status, count(a.id) AS count
             FROM unnest(enum_range(NULL::article_status)) AS s(status)
             LEFT JOIN articles a ON a.status = s.status AND a.deleted_at IS NULL
            GROUP BY s.status ORDER BY s.status`,
        ),
        this.dataSource.query<Row[]>(
          `WITH ${WEEKS_CTE},
           reg AS (
             SELECT ${wk('created_at')} AS week, count(*) AS n FROM users
              WHERE created_at >= $1::timestamptz AND created_at < $2::timestamptz
              GROUP BY 1
           ),
           pub AS (
             SELECT ${wk('published_at')} AS week, count(*) AS n FROM articles
              WHERE status = 'PUBLISHED' AND deleted_at IS NULL
                AND published_at >= $1::timestamptz AND published_at < $2::timestamptz
              GROUP BY 1
           ),
           com AS (
             SELECT ${wk('c.created_at')} AS week, count(*) AS n
               FROM comments c JOIN articles a ON a.id = c.article_id AND a.deleted_at IS NULL
              WHERE ${COUNTED_COMMENT}
                AND c.created_at >= $1::timestamptz AND c.created_at < $2::timestamptz
              GROUP BY 1
           ),
           vw AS (
             SELECT ${wk('v.viewed_at')} AS week, count(*) AS n
               FROM article_views v JOIN articles a ON a.id = v.article_id AND a.deleted_at IS NULL
              WHERE v.viewed_at >= $1::timestamptz AND v.viewed_at < $2::timestamptz
              GROUP BY 1
           )
           SELECT to_char(w.week, 'YYYY-MM-DD') AS bucket,
                  reg.n AS registrations, pub.n AS published, com.n AS comments, vw.n AS views
             FROM weeks w
             LEFT JOIN reg ON reg.week = w.week
             LEFT JOIN pub ON pub.week = w.week
             LEFT JOIN com ON com.week = w.week
             LEFT JOIN vw  ON vw.week  = w.week
            ORDER BY w.week`,
          params,
        ),
        this.dataSource.query<Row[]>(
          `WITH rv AS (
             SELECT article_id, count(*) AS n FROM article_views
              WHERE viewed_at >= $1::timestamptz AND viewed_at < $2::timestamptz
              GROUP BY article_id
           )
           SELECT c.slug, c.name, count(a.id) AS published, COALESCE(sum(rv.n), 0) AS views
             FROM categories c
             JOIN articles a ON a.category_id = c.id
                            AND a.status = 'PUBLISHED' AND a.deleted_at IS NULL
             LEFT JOIN rv ON rv.article_id = a.id
            GROUP BY c.id, c.slug, c.name
            ORDER BY views DESC, published DESC, c.name
            LIMIT ${TOP_CATEGORIES}`,
          params,
        ),
        this.dataSource.query<Row[]>(
          `SELECT
             (SELECT count(*) FROM users) AS users,
             (SELECT count(*) FROM articles
               WHERE status = 'PUBLISHED' AND deleted_at IS NULL) AS published,
             (SELECT count(*) FROM comments c
                JOIN articles a ON a.id = c.article_id AND a.deleted_at IS NULL
               WHERE ${COUNTED_COMMENT}) AS comments,
             (SELECT count(*) FROM article_views v
                JOIN articles a ON a.id = v.article_id AND a.deleted_at IS NULL) AS views`,
        ),
      ]);

    const weeks = fillBuckets(weekKeys(r.from, r.to), weekRows, [
      'registrations',
      'published',
      'comments',
      'views',
    ]);
    const series = (f: 'registrations' | 'published' | 'comments' | 'views') =>
      weeks.map((w) => ({ week: w.key, count: w[f] }));
    const t = totalRows[0] ?? {};

    return {
      range: r.range,
      ...bounds(r),
      usersByRole: roleRows.map((x) => ({
        role: x.role as string,
        count: toCount(x.count),
      })),
      registrationsPerWeek: series('registrations'),
      articlesByStatus: statusRows.map((x) => ({
        status: x.status as string,
        count: toCount(x.count),
      })),
      publishedPerWeek: series('published'),
      commentsPerWeek: series('comments'),
      viewsPerWeek: series('views'),
      topCategories: categoryRows.map((x) => ({
        slug: x.slug as string,
        name: x.name as string,
        published: toCount(x.published),
        views: toCount(x.views),
      })),
      totals: {
        users: toCount(t.users),
        publishedArticles: toCount(t.published),
        comments: toCount(t.comments),
        views: toCount(t.views),
      },
    };
  }
}

function iso(d: Date): string {
  return d.toISOString();
}

function toIso(value: unknown): string | null {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string') return new Date(value).toISOString();
  return null;
}

/** First and last day of the range (inclusive), `YYYY-MM-DD`. */
function bounds(r: ResolvedRange): { from: string; to: string } {
  return {
    from: dateKey(r.from),
    to: dateKey(new Date(r.to.getTime() - DAY_MS)),
  };
}
