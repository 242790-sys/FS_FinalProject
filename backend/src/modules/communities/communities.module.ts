import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ActivityLogsModule } from '../activity-logs/activity-logs.module';
import { CommunitiesController } from './communities.controller';
import { CommunitiesService } from './communities.service';
import { CommunityMember } from './entities/community-member.entity';
import { Community } from './entities/community.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([Community, CommunityMember]),
    ActivityLogsModule,
  ],
  controllers: [CommunitiesController],
  providers: [CommunitiesService],
})
export class CommunitiesModule {}
