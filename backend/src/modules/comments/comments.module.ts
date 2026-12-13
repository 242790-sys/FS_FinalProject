import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ActivityLogsModule } from '../activity-logs/activity-logs.module';
import { Article } from '../articles/entities/article.entity';
import { NotificationsModule } from '../notifications/notifications.module';
import { CommentThrottleGuard } from './comment-throttle.guard';
import {
  ArticleCommentsController,
  CommentsController,
  ModerationController,
} from './comments.controller';
import { CommentsService } from './comments.service';
import { Comment } from './entities/comment.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([Comment, Article]),
    ActivityLogsModule,
    NotificationsModule,
  ],
  controllers: [
    ArticleCommentsController,
    CommentsController,
    ModerationController,
  ],
  providers: [CommentsService, CommentThrottleGuard],
})
export class CommentsModule {}
