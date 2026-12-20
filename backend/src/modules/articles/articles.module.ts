import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ActivityLogsModule } from '../activity-logs/activity-logs.module';
import { BookmarksModule } from '../bookmarks/bookmarks.module';
import { CategoriesModule } from '../categories/categories.module';
import { LikesModule } from '../likes/likes.module';
import { TagsModule } from '../tags/tags.module';
import { UploadsModule } from '../uploads/uploads.module';
import { VersionsModule } from '../versions/versions.module';
import { WorkflowModule } from '../workflow/workflow.module';
import { ArticleSaveHook } from './article-save.hook';
import { ArticlesController } from './articles.controller';
import { ArticlesService } from './articles.service';
import { Article } from './entities/article.entity';
import { MeArticlesController } from './me-articles.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([Article]),
    ActivityLogsModule,
    CategoriesModule,
    TagsModule,
    UploadsModule,
    WorkflowModule,
    VersionsModule,
    LikesModule,
    BookmarksModule,
  ],
  controllers: [ArticlesController, MeArticlesController],
  providers: [ArticlesService, ArticleSaveHook],
  exports: [ArticlesService],
})
export class ArticlesModule {}
