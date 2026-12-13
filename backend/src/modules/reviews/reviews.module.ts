import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ActivityLogsModule } from '../activity-logs/activity-logs.module';
import { Article } from '../articles/entities/article.entity';
import { WorkflowModule } from '../workflow/workflow.module';
import { ArticleWorkflowController } from './article-workflow.controller';
import { ArticleReview } from './entities/article-review.entity';
import { ReviewsController } from './reviews.controller';
import { ReviewsService } from './reviews.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([Article, ArticleReview]),
    ActivityLogsModule,
    WorkflowModule,
  ],
  controllers: [ArticleWorkflowController, ReviewsController],
  providers: [ReviewsService],
})
export class ReviewsModule {}
