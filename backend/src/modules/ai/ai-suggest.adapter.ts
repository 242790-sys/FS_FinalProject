import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { Article } from '../articles/entities/article.entity';
import {
  AiSuggestPort,
  SubmitClassification,
} from '../workflow/ports/ai-suggest.port';
import { AiIndexerService } from './ai-indexer.service';
import { AiClient } from './ai.client';
import { AiService } from './ai.service';

/**
 * M6 binding of the workflow's AiSuggestPort (WorkflowModule, `useExisting`).
 *
 * - `classifyOnSubmit`: /classify before the submit transaction; any failure → null.
 * - `recordOnSubmit` (inside the transaction): fills `final_category_label` (the ai_label of the
 *   category the writer submitted with) on the latest earlier suggestion, then stores the
 *   submit-time classification (requested_by = actor) with the same final label.
 * - `onPublished`: post-commit, fire-and-forget upsert into the AI related-articles index.
 */
@Injectable()
export class AiSuggestPortAdapter extends AiSuggestPort {
  constructor(
    private readonly ai: AiClient,
    private readonly service: AiService,
    private readonly indexer: AiIndexerService,
  ) {
    super();
  }

  async classifyOnSubmit(
    article: Article,
  ): Promise<SubmitClassification | null> {
    try {
      return await this.ai.classify(article.title, article.bodyText);
    } catch {
      return null; // logged by AiClient
    }
  }

  async recordOnSubmit(
    manager: EntityManager,
    article: Article,
    actorId: string,
    classification: SubmitClassification | null,
  ): Promise<void> {
    const finalLabel = await this.finalLabel(manager, article.categoryId);
    await manager.query(
      `UPDATE ai_suggestions SET final_category_label = $2
        WHERE id = (SELECT id FROM ai_suggestions WHERE article_id = $1
                     ORDER BY created_at DESC, id DESC LIMIT 1)`,
      [article.id, finalLabel],
    );
    if (!classification) return;
    await this.service.insertSuggestion(
      manager,
      article.id,
      actorId,
      classification,
      finalLabel,
    );
  }

  override onPublished(articleId: string): void {
    this.indexer.reindexOneInBackground(articleId);
  }

  private async finalLabel(
    manager: EntityManager,
    categoryId: string | null,
  ): Promise<string | null> {
    if (!categoryId) return null;
    const rows: { ai_label: string | null }[] = await manager.query(
      'SELECT ai_label FROM categories WHERE id = $1',
      [categoryId],
    );
    const label = rows[0]?.ai_label?.trim();
    return label ? label : null;
  }
}
