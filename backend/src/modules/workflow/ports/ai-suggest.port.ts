import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { Article } from '../../articles/entities/article.entity';

/** Result of the submit-time classification (the AI service's /classify, camelCased). */
export interface SubmitClassification {
  modelVersion: string;
  category: { label: string; confidence: number } | null;
  alternatives: { label: string; confidence: number }[];
  tags: string[];
}

/**
 * Extension point for M6 (AI). On submit, `classifyOnSubmit` runs BEFORE the transaction
 * (network call, ~3 s timeout); a throw or `null` is tolerated and never blocks the submit.
 * `recordOnSubmit` runs INSIDE the transaction to store the ai_suggestions row
 * (and final_category_label); it is called with `null` when classification failed.
 * The AI never decides anything: no review or publish decision depends on this port.
 * `onPublished` (optional) runs AFTER a publish transaction committed, fire-and-forget, so
 * the AI service can add the article to its related-articles index (docs/06 §4); it must
 * never throw or block. Bound to AiSuggestPortAdapter (modules/ai) since M6.
 */
export abstract class AiSuggestPort {
  onPublished?(articleId: string): void;

  abstract classifyOnSubmit(
    article: Article,
  ): Promise<SubmitClassification | null>;

  abstract recordOnSubmit(
    manager: EntityManager,
    article: Article,
    actorId: string,
    classification: SubmitClassification | null,
  ): Promise<void>;
}

/** M3 default: no classification, nothing stored. Kept for tests. */
@Injectable()
export class NoopAiSuggestPort extends AiSuggestPort {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  classifyOnSubmit(article: Article): Promise<SubmitClassification | null> {
    return Promise.resolve(null);
  }

  recordOnSubmit(
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    manager: EntityManager,
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    article: Article,
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    actorId: string,
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    classification: SubmitClassification | null,
  ): Promise<void> {
    return Promise.resolve();
  }
}
