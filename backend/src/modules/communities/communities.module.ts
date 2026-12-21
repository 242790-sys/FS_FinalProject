import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ActivityLogsModule } from '../activity-logs/activity-logs.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { CommunitiesController } from './communities.controller';
import { CommunitiesService } from './communities.service';
import { CommunityCommentsService } from './community-comments.service';
import { CommunityPostsController } from './community-posts.controller';
import { CommunityPostsService } from './community-posts.service';
import { CommunityComment } from './entities/community-comment.entity';
import { CommunityMember } from './entities/community-member.entity';
import { CommunityPost } from './entities/community-post.entity';
import { Community } from './entities/community.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Community,
      CommunityMember,
      CommunityPost,
      CommunityComment,
    ]),
    ActivityLogsModule,
    NotificationsModule,
  ],
  controllers: [CommunitiesController, CommunityPostsController],
  providers: [
    CommunitiesService,
    CommunityPostsService,
    CommunityCommentsService,
  ],
})
export class CommunitiesModule {}
