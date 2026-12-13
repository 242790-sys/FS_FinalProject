import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { Article } from '../../articles/entities/article.entity';

export type WorkflowVersionReason = 'SUBMIT' | 'PUBLISH';

/**
 * Extension point for M4 (versions): snapshot the article inside the workflow transaction
 * (insert article_versions, bump articles.current_version). `article` is the row after the
 * status update. Content saves (reason SAVE) keep going through ArticleSaveHook.
 */
export abstract class VersionsPort {
  abstract snapshot(
    manager: EntityManager,
    article: Article,
    reason: WorkflowVersionReason,
    actorId: string,
  ): Promise<void>;
}

/** M3 default: does nothing. Since M4 the module binds VersionsPortAdapter instead; kept for tests. */
@Injectable()
export class NoopVersionsPort extends VersionsPort {
  snapshot(
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    manager: EntityManager,
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    article: Article,
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    reason: WorkflowVersionReason,
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    actorId: string,
  ): Promise<void> {
    return Promise.resolve();
  }
}
