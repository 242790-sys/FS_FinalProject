import { Injectable, Logger, OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectDataSource } from '@nestjs/typeorm';
import { waitUntil } from '@vercel/functions';
import { DataSource } from 'typeorm';
import { AppConfig } from '../../config/configuration';
import { AiClient, AiIndexDocument } from './ai.client';

/** Documents per /reindex request; only the first request of a full run sends full=true. */
const BATCH_SIZE = 200;
/** Background calls may take longer than the request-path timeout. */
const BACKGROUND_TIMEOUT_MS = 30_000;
/** Start-up attempts (the AI container may start after the API): now, +5 s, +15 s, +45 s. */
const STARTUP_DELAYS_MS = [0, 5_000, 15_000, 45_000];
/** At most one empty-index rebuild per this interval (health checks can be frequent). */
export const EMPTY_INDEX_RETRY_MS = 60_000;

/**
 * Keeps the AI service's in-memory index of PUBLISHED articles current (docs/06 §4):
 * a full reindex after start-up and an upsert after each publish. Everything here runs in
 * the background; failures are only logged and never affect a request.
 *
 * Work started while handling a request is handed to Vercel's `waitUntil`, so a serverless
 * function stays alive until it finishes. Outside Vercel `waitUntil` does nothing and the
 * promise simply runs on, as on any long-running server.
 */
@Injectable()
export class AiIndexerService implements OnApplicationShutdown {
  private readonly logger = new Logger(AiIndexerService.name);
  private timer: NodeJS.Timeout | null = null;
  private stopped = false;
  private rebuilding = false;
  private lastEmptyRebuild = -Infinity;

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly ai: AiClient,
    private readonly config: ConfigService<AppConfig, true>,
  ) {}

  /** Called from main.ts after `listen`. No-op when AI_REINDEX_ON_START is off (tests). */
  scheduleStartupReindex(): void {
    if (!this.config.get('ai', { infer: true }).reindexOnStart) return;
    this.attemptStartup(0);
  }

  /**
   * The AI service keeps its index in memory, so a restart on its own (e.g. a free host
   * waking from sleep) empties it while the API keeps running. When the AI reports an empty
   * index, rebuild it in the background: once at a time, at most once a minute.
   */
  rebuildIfEmpty(indexed: number | null, now = Date.now()): boolean {
    if (indexed !== 0 || this.stopped || this.rebuilding) return false;
    if (now - this.lastEmptyRebuild < EMPTY_INDEX_RETRY_MS) return false;
    this.lastEmptyRebuild = now;
    this.rebuilding = true;
    const rebuild = this.reindexAll()
      .then((n) => {
        if (n)
          this.logger.log(`AI index was empty; rebuilt with ${n} articles.`);
      })
      .catch((error: unknown) => {
        this.logger.warn(
          `Rebuilding the empty AI index failed: ${error instanceof Error ? error.message : String(error)}`,
        );
      })
      .finally(() => {
        this.rebuilding = false;
      });
    waitUntil(rebuild);
    return true;
  }

  /** Fire-and-forget upsert of one article after its publish committed. */
  reindexOneInBackground(articleId: string): void {
    if (this.stopped) return;
    const upsert = this.reindexOne(articleId).then(
      () => undefined,
      (error: unknown) => {
        this.logger.warn(
          `Reindex after publish failed for ${articleId}: ${error instanceof Error ? error.message : String(error)}`,
        );
      },
    );
    waitUntil(upsert);
  }

  /** Sends every published article with full=true (replaces the AI index). Returns the count. */
  async reindexAll(): Promise<number> {
    const docs = await this.documents();
    if (!docs.length) {
      await this.ai.reindex([], true, { timeoutMs: BACKGROUND_TIMEOUT_MS });
      return 0;
    }
    for (let i = 0; i < docs.length; i += BATCH_SIZE) {
      await this.ai.reindex(docs.slice(i, i + BATCH_SIZE), i === 0, {
        timeoutMs: BACKGROUND_TIMEOUT_MS,
      });
    }
    return docs.length;
  }

  /** Upserts one article (full=false). Not published (any more) → nothing sent. */
  async reindexOne(articleId: string): Promise<boolean> {
    const docs = await this.documents(articleId);
    if (!docs.length) return false;
    await this.ai.reindex(docs, false, { timeoutMs: BACKGROUND_TIMEOUT_MS });
    return true;
  }

  onApplicationShutdown(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  // ------------------------------------------------------------- internals

  private attemptStartup(attempt: number): void {
    if (this.stopped || attempt >= STARTUP_DELAYS_MS.length) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.reindexAll()
        .then((n) => this.logger.log(`AI index rebuilt with ${n} articles.`))
        .catch((error: unknown) => {
          const last = attempt + 1 >= STARTUP_DELAYS_MS.length;
          this.logger.warn(
            `Start-up AI reindex failed (attempt ${attempt + 1}/${STARTUP_DELAYS_MS.length}): ${
              error instanceof Error ? error.message : String(error)
            }${last ? '. Related articles use the tag fallback until the next publish.' : ''}`,
          );
          this.attemptStartup(attempt + 1);
        });
    }, STARTUP_DELAYS_MS[attempt]);
    this.timer.unref();
  }

  private async documents(articleId?: string): Promise<AiIndexDocument[]> {
    const rows: { id: string; title: string; text: string; tags: string[] }[] =
      await this.dataSource.query(
        `SELECT a.id, a.title, a.body_text AS text,
                COALESCE(array_agg(t.slug ORDER BY t.slug) FILTER (WHERE t.slug IS NOT NULL), '{}') AS tags
           FROM articles a
           LEFT JOIN article_tags atg ON atg.article_id = a.id
           LEFT JOIN tags t ON t.id = atg.tag_id
          WHERE a.status = 'PUBLISHED' AND a.deleted_at IS NULL
            ${articleId ? 'AND a.id = $1' : ''}
          GROUP BY a.id
          ORDER BY a.published_at, a.id`,
        articleId ? [articleId] : [],
      );
    return rows.map((r) => ({
      id: r.id,
      title: r.title,
      text: r.text ?? '',
      tags: r.tags ?? [],
    }));
  }
}
