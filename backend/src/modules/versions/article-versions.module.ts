import { Module } from '@nestjs/common';
import { ActivityLogsModule } from '../activity-logs/activity-logs.module';
import { TagsModule } from '../tags/tags.module';
import { WorkflowModule } from '../workflow/workflow.module';
import { VersionRestoreService } from './version-restore.service';
import { VersionsController } from './versions.controller';
import { VersionsModule } from './versions.module';

/** HTTP side of versions: list, open, restore (restore needs WorkflowService for T6). */
@Module({
  imports: [VersionsModule, TagsModule, ActivityLogsModule, WorkflowModule],
  controllers: [VersionsController],
  providers: [VersionRestoreService],
})
export class ArticleVersionsModule {}
