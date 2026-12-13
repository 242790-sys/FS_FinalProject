import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ActivityLogsModule } from '../activity-logs/activity-logs.module';
import { Article } from '../articles/entities/article.entity';
import { ArticleReview } from '../reviews/entities/article-review.entity';
import { AiModule } from '../ai/ai.module';
import { AiSuggestPortAdapter } from '../ai/ai-suggest.adapter';
import { AiSuggestPort } from './ports/ai-suggest.port';
import { NotificationsModule } from '../notifications/notifications.module';
import { NotificationsService } from '../notifications/notifications.service';
import { NotificationsPort } from './ports/notifications.port';
import { VersionsModule } from '../versions/versions.module';
import { VersionsPortAdapter } from '../versions/versions-port.adapter';
import { VersionsPort } from './ports/versions.port';
import { WorkflowService } from './workflow.service';

/**
 * Owns the article state machine. The three ports are extension points: VersionsPort is
 * bound to the real snapshotter since M4 (VersionsPortAdapter, from VersionsModule),
 * NotificationsPort to NotificationsService since M5, AiSuggestPort to AiSuggestPortAdapter
 * since M6 (NoopAiSuggestPort is kept for tests).
 * Rebind here, or with `overrideProvider` in tests.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([Article, ArticleReview]),
    ActivityLogsModule,
    VersionsModule,
    NotificationsModule,
    AiModule,
  ],
  providers: [
    WorkflowService,
    { provide: NotificationsPort, useExisting: NotificationsService },
    { provide: VersionsPort, useExisting: VersionsPortAdapter },
    { provide: AiSuggestPort, useExisting: AiSuggestPortAdapter },
  ],
  exports: [WorkflowService, NotificationsPort, VersionsPort, AiSuggestPort],
})
export class WorkflowModule {}
