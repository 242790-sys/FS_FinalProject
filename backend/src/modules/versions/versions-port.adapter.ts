import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { Article } from '../articles/entities/article.entity';
import {
  VersionsPort,
  WorkflowVersionReason,
} from '../workflow/ports/versions.port';
import { VersionsService } from './versions.service';

/** M4 binding of the workflow's VersionsPort: SUBMIT / PUBLISH always snapshot. */
@Injectable()
export class VersionsPortAdapter extends VersionsPort {
  constructor(private readonly versions: VersionsService) {
    super();
  }

  async snapshot(
    manager: EntityManager,
    article: Article,
    reason: WorkflowVersionReason,
    actorId: string,
  ): Promise<void> {
    await this.versions.snapshot(manager, article, reason, actorId);
  }
}
