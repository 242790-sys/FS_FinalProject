import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { Role } from '../../common/enums/role.enum';
import { AppException } from '../../common/exceptions/app.exception';
import { AuthUser } from '../../common/interfaces/auth-user.interface';
import { AppConfig } from '../../config/configuration';
import {
  ActivityAction,
  EntityType,
} from '../activity-logs/activity-log.constants';
import { ActivityLogService } from '../activity-logs/activity-logs.service';
import {
  articleLocked,
  articleNotFound,
  canAuthorEdit,
  canViewUnpublished,
} from '../articles/article-rules';
import { Article } from '../articles/entities/article.entity';
import { Category } from '../categories/entities/category.entity';
import { SubmitClassification } from '../workflow/ports/ai-suggest.port';
import {
  acceptedSubset,
  AiMetrics,
  aiUnavailable,
  buildMetrics,
  categoriesByLabel,
  CategoryRef,
  clampConfidence,
  LABEL_MAX,
  LabelAggregate,
  MAX_ALTERNATIVES,
  MODEL_VERSION_MAX,
  normalizeSuggestedTags,
  suggestionNotFound,
  SuggestionView,
  SuggestResponse,
  toSuggestionView,
} from './ai-rules';
import { AiClassification, AiClient, AiServiceError } from './ai.client';
import { UpdateSuggestionDto } from './dto/update-suggestion.dto';
import { AiSuggestion } from './entities/ai-suggestion.entity';
import { RelatedService } from './related.service';

function notAuthor(): AppException {
  return new AppException(
    HttpStatus.FORBIDDEN,
    'NOT_ARTICLE_AUTHOR',
    'Only the author can use suggestions for this article.',
  );
}

/** 404 for anyone who may not see the article; 403 for staff who can see it but are not the author. */
function assertAuthor(
  actor: AuthUser,
  article: Article | null,
): asserts article is Article {
  if (!article) throw articleNotFound();
  if (article.authorId === actor.id) return;
  if (actor.role === Role.ADMIN || canViewUnpublished(actor, article)) {
    throw notAuthor();
  }
  throw articleNotFound();
}

/**
 * Writer-facing AI suggestions (FR-11) and live evaluation (docs/06 §6). The AI only
 * suggests: nothing here changes an article; acceptance is recorded for metrics only.
 */
@Injectable()
export class AiService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly ai: AiClient,
    private readonly related: RelatedService,
    private readonly config: ConfigService<AppConfig, true>,
    private readonly activityLogs: ActivityLogService,
  ) {}

  private get threshold(): number {
    return this.config.get('ai', { infer: true }).lowConfidenceThreshold;
  }

  /** `POST /articles/:id/ai/suggest`: classify current content, store, return with related. */
  async suggest(articleId: string, actor: AuthUser): Promise<SuggestResponse> {
    const article = await this.dataSource
      .getRepository(Article)
      .findOne({ where: { id: articleId } });
    assertAuthor(actor, article);
    if (!canAuthorEdit(article.status)) throw articleLocked(article.status);
    if (!article.title.trim() && !article.bodyText.trim()) {
      throw new AppException(
        HttpStatus.UNPROCESSABLE_ENTITY,
        'AI_NEEDS_CONTENT',
        'Write a title or a few sentences first, then ask for suggestions.',
      );
    }

    let classification: AiClassification;
    try {
      classification = await this.ai.classify(article.title, article.bodyText);
    } catch (error) {
      if (error instanceof AiServiceError) throw aiUnavailable();
      throw error;
    }

    const row = await this.insertSuggestion(
      this.dataSource.manager,
      article.id,
      actor.id,
      classification,
    );
    if (!row) throw aiUnavailable(); // the model returned no label at all

    const [byLabel, related] = await Promise.all([
      this.categoryMap(),
      this.related.aiRefsForContent({
        articleId: article.id,
        title: article.title,
        text: article.bodyText,
      }),
    ]);
    return { ...toSuggestionView(row, byLabel, this.threshold), related };
  }

  /** `PATCH /ai/suggestions/:id`: what the writer used. Tags outside the suggestion are ignored. */
  async recordAcceptance(
    id: string,
    actor: AuthUser,
    dto: UpdateSuggestionDto,
  ): Promise<SuggestionView> {
    const repo = this.dataSource.getRepository(AiSuggestion);
    const row = await repo.findOne({ where: { id } });
    if (!row) throw suggestionNotFound();
    const article = await this.dataSource
      .getRepository(Article)
      .findOne({ where: { id: row.articleId } });
    if (!article) throw suggestionNotFound();
    assertAuthor(actor, article);

    row.acceptedCategory = dto.acceptedCategory;
    row.acceptedTags = acceptedSubset(row.suggestedTags, dto.acceptedTags);
    await this.dataSource.transaction(async (manager) => {
      await manager.getRepository(AiSuggestion).update(
        { id },
        {
          acceptedCategory: row.acceptedCategory,
          acceptedTags: row.acceptedTags,
        },
      );
      // Audit only when something was actually used (a dismiss is not an acceptance).
      if (row.acceptedCategory || row.acceptedTags?.length) {
        await this.activityLogs.record(
          {
            actorId: actor.id,
            action: ActivityAction.AI_SUGGESTION_ACCEPTED,
            entityType: EntityType.ARTICLE,
            entityId: article.id,
            metadata: {
              suggestionId: row.id,
              modelVersion: row.modelVersion,
              category: row.acceptedCategory ? row.suggestedCategory : null,
              tags: row.acceptedTags,
            },
          },
          manager,
        );
      }
    });
    return toSuggestionView(row, await this.categoryMap(), this.threshold);
  }

  /** `GET /articles/:id/ai/latest`: context for author, editors (not drafts) and admins. */
  async latestFor(articleId: string, actor: AuthUser): Promise<SuggestionView> {
    const article = await this.dataSource
      .getRepository(Article)
      .findOne({ where: { id: articleId } });
    if (!article || !canViewUnpublished(actor, article)) {
      throw articleNotFound();
    }
    const row = await this.dataSource.getRepository(AiSuggestion).findOne({
      where: { articleId },
      order: { createdAt: 'DESC', id: 'DESC' },
    });
    if (!row) {
      throw new AppException(
        HttpStatus.NOT_FOUND,
        'NOT_FOUND',
        'There is no AI suggestion for this article yet.',
      );
    }
    return toSuggestionView(row, await this.categoryMap(), this.threshold);
  }

  /** `GET /admin/ai/metrics`. */
  async metrics(): Promise<AiMetrics> {
    const [modelVersion, rows, byLabel] = await Promise.all([
      this.ai
        .health({ quiet: true })
        .then((h) => h.modelVersion ?? 'unknown')
        .catch(() => null),
      this.dataSource.query<
        {
          label: string;
          suggestions: number;
          decided: number;
          accepted_category: number;
          suggested_tags: number;
          accepted_tags: number;
          compared: number;
          agreed: number;
          avg_confidence: number;
        }[]
      >(
        `SELECT s.suggested_category AS label,
                count(*)::int AS suggestions,
                count(s.accepted_category)::int AS decided,
                count(*) FILTER (WHERE s.accepted_category)::int AS accepted_category,
                COALESCE(sum(cardinality(s.suggested_tags)) FILTER (WHERE s.accepted_tags IS NOT NULL), 0)::int AS suggested_tags,
                COALESCE(sum(cardinality(s.accepted_tags)) FILTER (WHERE s.accepted_tags IS NOT NULL), 0)::int AS accepted_tags,
                count(s.final_category_label)::int AS compared,
                count(*) FILTER (WHERE lower(s.final_category_label) = lower(s.suggested_category))::int AS agreed,
                COALESCE(avg(s.category_confidence), 0)::float AS avg_confidence
           FROM ai_suggestions s
          GROUP BY s.suggested_category`,
      ),
      this.categoryMap(),
    ]);
    const aggregates: LabelAggregate[] = rows.map((r) => ({
      label: r.label,
      suggestions: Number(r.suggestions),
      decided: Number(r.decided),
      acceptedCategory: Number(r.accepted_category),
      suggestedTags: Number(r.suggested_tags),
      acceptedTags: Number(r.accepted_tags),
      compared: Number(r.compared),
      agreed: Number(r.agreed),
      avgConfidence: Number(r.avg_confidence),
    }));
    return buildMetrics(aggregates, byLabel, modelVersion);
  }

  // ----------------------------------------------- used by AiSuggestPortAdapter

  /**
   * Stores one classification with `manager` (the submit transaction, or the default
   * manager). Returns null without writing when the model returned no label at all.
   */
  async insertSuggestion(
    manager: EntityManager,
    articleId: string,
    actorId: string,
    c: AiClassification | SubmitClassification,
    finalCategoryLabel: string | null = null,
  ): Promise<AiSuggestion | null> {
    // No top category: fall back to the best alternative (always low confidence in practice).
    const top = c.category?.label.trim() ? c.category : c.alternatives[0];
    if (!top || !top.label.trim()) return null;
    const repo = manager.getRepository(AiSuggestion);
    return repo.save(
      repo.create({
        articleId,
        requestedBy: actorId,
        modelVersion: (c.modelVersion || 'unknown').slice(0, MODEL_VERSION_MAX),
        suggestedCategory: top.label.trim().slice(0, LABEL_MAX),
        categoryConfidence: clampConfidence(top.confidence),
        alternativeCategories: c.alternatives
          .filter((a) => a !== top && a.label.trim())
          .slice(0, MAX_ALTERNATIVES)
          .map((a) => ({
            label: a.label.trim().slice(0, LABEL_MAX),
            confidence: clampConfidence(a.confidence),
          })),
        suggestedTags: normalizeSuggestedTags(c.tags),
        acceptedCategory: null,
        acceptedTags: null,
        finalCategoryLabel,
      }),
    );
  }

  async categoryMap(
    manager: EntityManager = this.dataSource.manager,
  ): Promise<Map<string, CategoryRef>> {
    const categories = await manager.getRepository(Category).find({
      select: { id: true, name: true, aiLabel: true },
      order: { name: 'ASC' },
    });
    return categoriesByLabel(categories);
  }
}
