import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { VersionsService } from '../versions/versions.service';
import { Article } from './entities/article.entity';

export type ArticleSaveReason = 'CREATE' | 'SAVE';

export interface ArticleSavedEvent {
  /** The transaction the save runs in; anything written here commits or rolls back with it. */
  manager: EntityManager;
  /** The article row after the write (status already updated). */
  article: Article;
  actorId: string;
  reason: ArticleSaveReason;
  /** Tag slugs now on the article (the snapshot re-reads them from the DB). */
  tagSlugs: string[];
}

/**
 * Called inside the create/update transaction after the article and its tags are written
 * (docs/03 §5 "Save draft"). Version policy (FR-05.1):
 * - CREATE: always version 1, recorded with reason SAVE (a new article always has a title);
 * - SAVE: a new version only when title/excerpt/body/category/tags differ from the latest.
 * A throw here rolls the whole save back.
 */
@Injectable()
export class ArticleSaveHook {
  constructor(private readonly versions: VersionsService) {}

  async afterSave(event: ArticleSavedEvent): Promise<void> {
    if (event.reason === 'CREATE') {
      await this.versions.snapshot(
        event.manager,
        event.article,
        'SAVE',
        event.actorId,
      );
      return;
    }
    await this.versions.snapshotIfChanged(
      event.manager,
      event.article,
      event.actorId,
    );
  }
}
