import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { ArticleStatus } from '../../common/enums/article-status.enum';
import { AppConfig } from '../../config/configuration';
import { articleNotFound } from '../articles/article-rules';
import {
  deriveVisitorKeySecret,
  hashVisitorToken,
  isBotUserAgent,
  shouldCountView,
} from './view-tracking';

export interface ViewInput {
  articleId: string;
  /** Logged-in caller (Bearer token), if any. */
  userId?: string | null;
  /** Raw `sid_v` cookie value for anonymous visitors (never stored). */
  visitorToken?: string | null;
  userAgent?: string | null;
}

export type ViewOutcome =
  'COUNTED' | 'DUPLICATE' | 'OWN_ARTICLE' | 'BOT' | 'NO_IDENTITY';

/**
 * Records article views (FR-10). One counted view per (viewer or visitor, article) per 30
 * minutes; authors viewing their own article and obvious bots are ignored. The insert and
 * the `articles.view_count` increment run in one transaction, serialised per
 * (article, identity) with a transaction-scoped advisory lock so two concurrent requests
 * cannot both pass the dedupe check.
 */
@Injectable()
export class ViewsService {
  private readonly visitorKeySecret: Buffer;

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    config: ConfigService<AppConfig, true>,
  ) {
    this.visitorKeySecret = deriveVisitorKeySecret(
      config.get('auth', { infer: true }).refreshSecret,
    );
  }

  visitorKey(token: string): string {
    return hashVisitorToken(token, this.visitorKeySecret);
  }

  recordView(input: ViewInput): Promise<ViewOutcome> {
    return this.dataSource.transaction(async (manager) => {
      const rows: { author_id: string }[] = await manager.query(
        `SELECT author_id FROM articles
          WHERE id = $1 AND status = $2 AND deleted_at IS NULL`,
        [input.articleId, ArticleStatus.PUBLISHED],
      );
      if (!rows.length) throw articleNotFound();
      if (isBotUserAgent(input.userAgent)) return 'BOT';
      if (input.userId && input.userId === rows[0].author_id) {
        return 'OWN_ARTICLE';
      }

      const viewerId = input.userId ?? null;
      const visitorKey =
        !viewerId && input.visitorToken
          ? this.visitorKey(input.visitorToken)
          : null;
      if (!viewerId && !visitorKey) return 'NO_IDENTITY';

      const identity = viewerId ? `u:${viewerId}` : `v:${visitorKey}`;
      await manager.query(
        `SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`,
        [`article-view:${input.articleId}:${identity}`],
      );
      const last: { last: Date | null; now: Date }[] = await manager.query(
        `SELECT max(viewed_at) AS last, now() AS now FROM article_views
          WHERE article_id = $1
            AND ${viewerId ? 'viewer_id' : 'visitor_key'} = $2
            AND viewed_at > now() - interval '1 hour'`,
        [input.articleId, viewerId ?? visitorKey],
      );
      if (!shouldCountView(last[0].last, new Date(last[0].now))) {
        return 'DUPLICATE';
      }

      await manager.query(
        `INSERT INTO article_views (article_id, viewer_id, visitor_key) VALUES ($1, $2, $3)`,
        [input.articleId, viewerId, visitorKey],
      );
      // Raw SQL so articles.updated_at is not touched (as for like_count).
      await manager.query(
        `UPDATE articles SET view_count = view_count + 1 WHERE id = $1`,
        [input.articleId],
      );
      return 'COUNTED';
    });
  }
}
