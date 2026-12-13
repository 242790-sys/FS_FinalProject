import { Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, In } from 'typeorm';
import { ArticleStatus } from '../../common/enums/article-status.enum';
import { articleNotFound } from '../articles/article-rules';
import {
  ArticleSummaryDto,
  toArticleSummaryDto,
} from '../articles/dto/article.dto';
import { Article } from '../articles/entities/article.entity';
import {
  FallbackCandidate,
  orderAiIds,
  rankFallback,
  RELATED_LIMIT,
  RelatedRef,
} from './ai-rules';
import { AiClient } from './ai.client';

export interface RelatedResponse {
  items: ArticleSummaryDto[];
  source: 'ai' | 'fallback';
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SUMMARY_RELATIONS = { author: true, category: true, tags: true } as const;
/** Candidates fetched for the fallback before ranking in TS. */
const FALLBACK_POOL = 60;

/**
 * Related articles (FR-08.3, FR-11.3): AI similarity first; when the AI service fails or
 * returns nothing usable, the tag/category fallback (NFR-09). Only PUBLISHED, non-deleted
 * articles are ever returned.
 */
@Injectable()
export class RelatedService {
  private readonly logger = new Logger(RelatedService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly ai: AiClient,
  ) {}

  /** `GET /articles/:id/related`. */
  async forPublished(articleId: string): Promise<RelatedResponse> {
    const article = await this.dataSource.getRepository(Article).findOne({
      where: { id: articleId, status: ArticleStatus.PUBLISHED },
    });
    if (!article) throw articleNotFound();

    let ids: string[] = [];
    try {
      const items = await this.ai.related({
        articleId: article.id,
        title: article.title,
        text: article.bodyText,
        k: RELATED_LIMIT,
      });
      ids = orderAiIds(
        items,
        await this.publishedIds(items.map((i) => i.articleId)),
        article.id,
      );
    } catch {
      // Logged by AiClient; fall back below.
      ids = [];
    }
    if (ids.length) {
      return { items: await this.summaries(ids), source: 'ai' };
    }
    const fallback = await this.fallbackIds(article);
    return { items: await this.summaries(fallback), source: 'fallback' };
  }

  /**
   * For the writer's suggest panel: AI only (with scores). Any failure → [] (classification
   * already succeeded, so the suggestion is still useful).
   */
  async aiRefsForContent(input: {
    articleId: string;
    title: string;
    text: string;
  }): Promise<RelatedRef[]> {
    try {
      const items = await this.ai.related({ ...input, k: RELATED_LIMIT });
      const ids = orderAiIds(
        items,
        await this.publishedIds(items.map((i) => i.articleId)),
        input.articleId,
      );
      if (!ids.length) return [];
      const rows = await this.dataSource.getRepository(Article).find({
        where: { id: In(ids), status: ArticleStatus.PUBLISHED },
        select: { id: true, title: true, slug: true },
      });
      const byId = new Map(rows.map((r) => [r.id, r]));
      const score = new Map(items.map((i) => [i.articleId, i.score]));
      return ids
        .map((id) => byId.get(id))
        .filter((a): a is Article => Boolean(a))
        .map((a) => ({
          id: a.id,
          title: a.title,
          slug: a.slug,
          score: Math.round((score.get(a.id) ?? 0) * 1000) / 1000,
        }));
    } catch (error) {
      this.logger.debug(
        `Related lookup for suggestion failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      return [];
    }
  }

  // ------------------------------------------------------------- internals

  private async publishedIds(candidates: string[]): Promise<Set<string>> {
    const ids = [...new Set(candidates.filter((id) => UUID.test(id)))];
    if (!ids.length) return new Set();
    const rows: { id: string }[] = await this.dataSource.query(
      `SELECT id FROM articles
        WHERE id = ANY($1::uuid[]) AND status = 'PUBLISHED' AND deleted_at IS NULL`,
      [ids],
    );
    return new Set(rows.map((r) => r.id));
  }

  /** Most shared tags, then same category, newest first (rankFallback). */
  private async fallbackIds(article: Article): Promise<string[]> {
    const rows: {
      id: string;
      shared_tags: number;
      same_category: boolean;
      published_at: Date;
    }[] = await this.dataSource.query(
      `SELECT a.id,
              (SELECT count(*)::int FROM article_tags x
                 JOIN article_tags y ON y.tag_id = x.tag_id AND y.article_id = $1
                WHERE x.article_id = a.id) AS shared_tags,
              (a.category_id IS NOT DISTINCT FROM $2::uuid AND $2::uuid IS NOT NULL) AS same_category,
              a.published_at
         FROM articles a
        WHERE a.status = 'PUBLISHED' AND a.deleted_at IS NULL AND a.id <> $1
          AND (a.category_id = $2::uuid
               OR EXISTS (SELECT 1 FROM article_tags x
                            JOIN article_tags y ON y.tag_id = x.tag_id AND y.article_id = $1
                           WHERE x.article_id = a.id))
        ORDER BY shared_tags DESC, same_category DESC, a.published_at DESC, a.id DESC
        LIMIT ${FALLBACK_POOL}`,
      [article.id, article.categoryId],
    );
    const candidates: FallbackCandidate[] = rows.map((r) => ({
      id: r.id,
      sharedTags: Number(r.shared_tags),
      sameCategory: Boolean(r.same_category),
      publishedAt: r.published_at,
    }));
    return rankFallback(candidates, article.id);
  }

  private async summaries(ids: string[]): Promise<ArticleSummaryDto[]> {
    if (!ids.length) return [];
    const rows = await this.dataSource.getRepository(Article).find({
      where: { id: In(ids), status: ArticleStatus.PUBLISHED },
      relations: SUMMARY_RELATIONS,
    });
    const byId = new Map(rows.map((r) => [r.id, r]));
    return ids
      .map((id) => byId.get(id))
      .filter((a): a is Article => Boolean(a))
      .map(toArticleSummaryDto);
  }
}
