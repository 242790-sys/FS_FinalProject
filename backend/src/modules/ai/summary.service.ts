import { createHash } from 'crypto';
import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { ArticleStatus } from '../../common/enums/article-status.enum';
import { AppException } from '../../common/exceptions/app.exception';
import { AuthUser } from '../../common/interfaces/auth-user.interface';
import { AppConfig } from '../../config/configuration';
import { articleNotFound, canViewUnpublished } from '../articles/article-rules';
import { Article } from '../articles/entities/article.entity';
import { AiArticleSummary, AiClient, AiServiceError } from './ai.client';
import { AiSummary } from './entities/ai-summary.entity';

export interface SummaryView {
  summary: string;
  keyPoints: string[];
  model: string;
  /** Only the first part of a very long story was read. */
  truncated: boolean;
  /** The story has changed since this was written. */
  outdated: boolean;
  createdAt: Date;
}

const contentHash = (a: Article) =>
  createHash('sha256').update(`${a.title}\n${a.bodyText}`).digest('hex');

const toView = (row: AiSummary, hash: string): SummaryView => ({
  summary: row.summary,
  keyPoints: row.keyPoints,
  model: row.model,
  truncated: row.truncated,
  outdated: row.contentHash !== hash,
  createdAt: row.createdAt,
});

const limitReached = (message: string) =>
  new AppException(
    HttpStatus.TOO_MANY_REQUESTS,
    'AI_SUMMARY_LIMIT',
    `${message} Try again later; you can review the story as usual.`,
  );

/**
 * Optional summaries for editors (docs/06 §10). Runs only when an editor asks, never on
 * drafts, and nothing in the workflow depends on it. Separate from the classifier (AiService).
 */
@Injectable()
export class SummaryService {
  /**
   * Who each summary now being written is for. Counted with the stored ones, so requests
   * sent at the same moment can't all pass the limits before the first one is saved.
   * In memory, like the rate limits: it covers one API process.
   */
  private readonly inProgress: string[] = [];

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly ai: AiClient,
    private readonly config: ConfigService<AppConfig, true>,
  ) {}

  /** The latest stored summary, or null. Never contacts the AI service. */
  async latest(
    articleId: string,
    actor: AuthUser,
  ): Promise<{ summary: SummaryView | null }> {
    const article = await this.findArticle(articleId, actor);
    const row = await this.latestRow(article.id);
    return { summary: row && toView(row, contentHash(article)) };
  }

  /** Returns the stored summary when the story hasn't changed; otherwise asks for a new one. */
  async summarise(articleId: string, actor: AuthUser): Promise<SummaryView> {
    const article = await this.findArticle(articleId, actor);
    if (article.status === ArticleStatus.DRAFT) {
      throw new AppException(
        HttpStatus.CONFLICT,
        'ARTICLE_IS_DRAFT',
        'Drafts stay private, so they can’t be summarised.',
      );
    }
    if (!article.bodyText.trim()) {
      throw new AppException(
        HttpStatus.UNPROCESSABLE_ENTITY,
        'AI_NEEDS_CONTENT',
        'This story has no text to summarise.',
      );
    }

    const hash = contentHash(article);
    const stored = await this.latestRow(article.id);
    if (stored?.contentHash === hash) return toView(stored, hash);

    const ahead = [...this.inProgress];
    this.inProgress.push(actor.id);
    try {
      await this.checkDailyLimits(actor.id, ahead);
      const result = await this.ask(article);
      const repo = this.dataSource.getRepository(AiSummary);
      const row = await repo.save(
        repo.create({
          articleId: article.id,
          requestedBy: actor.id,
          contentHash: hash,
          ...result,
        }),
      );
      return toView(row, hash);
    } finally {
      this.inProgress.splice(this.inProgress.indexOf(actor.id), 1);
    }
  }

  private async findArticle(id: string, actor: AuthUser): Promise<Article> {
    const article = await this.dataSource
      .getRepository(Article)
      .findOne({ where: { id } });
    if (!article || !canViewUnpublished(actor, article)) {
      throw articleNotFound();
    }
    return article;
  }

  private latestRow(articleId: string): Promise<AiSummary | null> {
    return this.dataSource.getRepository(AiSummary).findOne({
      where: { articleId },
      order: { createdAt: 'DESC', id: 'DESC' },
    });
  }

  /** Keeps Sonder below the provider's free daily quota (docs/06 §10). */
  private async checkDailyLimits(
    userId: string,
    ahead: string[],
  ): Promise<void> {
    const { summariesPerDay, summariesPerUserPerDay } = this.config.get('ai', {
      infer: true,
    });
    const [used] = await this.dataSource.query<{ all: number; mine: number }[]>(
      `SELECT count(*)::int AS "all",
              count(*) FILTER (WHERE requested_by = $1)::int AS "mine"
         FROM ai_summaries
        WHERE created_at > now() - interval '24 hours'`,
      [userId],
    );
    const mineAhead = ahead.filter((id) => id === userId).length;
    if (used.mine + mineAhead >= summariesPerUserPerDay) {
      throw limitReached('You’ve used all your AI summaries for today.');
    }
    if (used.all + ahead.length >= summariesPerDay) {
      throw limitReached('Sonder has used all its AI summaries for today.');
    }
  }

  private async ask(article: Article): Promise<AiArticleSummary> {
    try {
      return await this.ai.summarise(article.title, article.bodyText);
    } catch (error) {
      if (!(error instanceof AiServiceError)) throw error;
      if (error.status === 429) {
        throw limitReached('The AI helper is busy or out of free requests.');
      }
      throw new AppException(
        HttpStatus.SERVICE_UNAVAILABLE,
        'AI_SUMMARY_UNAVAILABLE',
        'Summaries aren’t available right now. You can review the story as usual.',
      );
    }
  }
}
