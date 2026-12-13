import { Controller, Get, Param, Patch, Query } from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { PaginatedResponse } from '../../common/dto/paginated-response.dto';
import { AuthUser } from '../../common/interfaces/auth-user.interface';
import { uuidParam } from '../../common/pipes/uuid-param.pipe';
import {
  NotificationDto,
  ReadAllResultDto,
  UnreadCountDto,
} from './dto/notification.dto';
import { NotificationsQueryDto } from './dto/notifications-query.dto';
import { NotificationsService } from './notifications.service';

/** Bell panel (docs/04 §9). Any logged-in user; always the caller's own notifications. */
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Query() query: NotificationsQueryDto,
  ): Promise<PaginatedResponse<NotificationDto>> {
    return this.notifications.list(user, query);
  }

  /** Polled every 30 s by the top bar. */
  @Get('unread-count')
  unreadCount(@CurrentUser() user: AuthUser): Promise<UnreadCountDto> {
    return this.notifications.unreadCount(user);
  }

  @Patch('read-all')
  readAll(@CurrentUser() user: AuthUser): Promise<ReadAllResultDto> {
    return this.notifications.markAllRead(user);
  }

  @Patch(':id/read')
  read(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidParam('Notification')) id: string,
  ): Promise<NotificationDto> {
    return this.notifications.markRead(user, id);
  }
}
