import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ArticleVersion } from './entities/article-version.entity';
import { VersionsPortAdapter } from './versions-port.adapter';
import { VersionsService } from './versions.service';

/**
 * Core of the versions domain: the entity, snapshots and reads. It depends on nothing but
 * TypeORM so WorkflowModule (VersionsPort) and ArticlesModule (ArticleSaveHook) can import
 * it. The HTTP endpoints, including restore (which needs WorkflowService), live in
 * ArticleVersionsModule to avoid a module cycle.
 */
@Module({
  imports: [TypeOrmModule.forFeature([ArticleVersion])],
  providers: [VersionsService, VersionsPortAdapter],
  exports: [VersionsService, VersionsPortAdapter],
})
export class VersionsModule {}
