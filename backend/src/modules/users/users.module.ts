import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ActivityLogsModule } from '../activity-logs/activity-logs.module';
import { AdminUsersController } from './admin-users.controller';
import { AuthStateCache } from './auth-state.cache';
import { User } from './entities/user.entity';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';

@Module({
  imports: [TypeOrmModule.forFeature([User]), ActivityLogsModule],
  controllers: [UsersController, AdminUsersController],
  providers: [UsersService, AuthStateCache],
  exports: [UsersService, AuthStateCache],
})
export class UsersModule {}
