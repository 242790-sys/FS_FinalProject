import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, IsNull, Repository } from 'typeorm';
import {
  paginate,
  PaginatedResponse,
} from '../../common/dto/paginated-response.dto';
import { AppException } from '../../common/exceptions/app.exception';
import { AuthUser } from '../../common/interfaces/auth-user.interface';
import {
  NotificationsPort,
  NotifyInput,
} from '../workflow/ports/notifications.port';
import {
  NotificationDto,
  ReadAllResultDto,
  toNotificationDto,
  UnreadCountDto,
} from './dto/notification.dto';
import { NotificationsQueryDto } from './dto/notifications-query.dto';
import { Notification } from './entities/notification.entity';
import { clampTitle, resolveRecipients } from './notification-recipients';

function notificationNotFound(): AppException {
  return new AppException(
    HttpStatus.NOT_FOUND,
    'NOT_FOUND',
    'Notification not found.',
  );
}

/**
 * FR-09. `notify()` is the real NotificationsPort (bound in WorkflowModule): it writes with
 * the caller's EntityManager, so the rows commit or roll back with the caller's transaction,
 * and an insert failure aborts it. The rest serves the bell panel.
 */
@Injectable()
export class NotificationsService extends NotificationsPort {
  constructor(
    @InjectRepository(Notification)
    private readonly notifications: Repository<Notification>,
  ) {
    super();
  }

  async notify(manager: EntityManager, input: NotifyInput): Promise<void> {
    let roleUserIds: string[] = [];
    if (input.role) {
      const rows: { id: string }[] = await manager.query(
        `SELECT id FROM users WHERE role = $1 AND is_active ORDER BY created_at, id`,
        [input.role],
      );
      roleUserIds = rows.map((r) => r.id);
    }
    const recipients = resolveRecipients({
      recipientIds: input.recipientIds,
      roleUserIds,
      excludeIds: input.excludeIds,
      actorId: input.actorId,
    });
    if (!recipients.length) return;

    const title = clampTitle(input.title);
    await manager
      .createQueryBuilder()
      .insert()
      .into(Notification)
      .values(
        recipients.map((recipientId) => ({
          recipientId,
          type: input.type,
          title,
          link: input.link,
          articleId: input.articleId,
        })),
      )
      .execute();
  }

  async list(
    user: AuthUser,
    query: NotificationsQueryDto,
  ): Promise<PaginatedResponse<NotificationDto>> {
    const [rows, total] = await this.notifications.findAndCount({
      where: {
        recipientId: user.id,
        ...(query.unread ? { readAt: IsNull() } : {}),
      },
      order: { createdAt: 'DESC', id: 'DESC' },
      skip: query.skip,
      take: query.limit,
    });
    return paginate(
      rows.map(toNotificationDto),
      total,
      query.page,
      query.limit,
    );
  }

  async unreadCount(user: AuthUser): Promise<UnreadCountDto> {
    const count = await this.notifications.count({
      where: { recipientId: user.id, readAt: IsNull() },
    });
    return { count };
  }

  /** Own notifications only; anyone else's id is a 404. Already-read keeps its read time. */
  async markRead(user: AuthUser, id: string): Promise<NotificationDto> {
    await this.notifications
      .createQueryBuilder()
      .update(Notification)
      .set({ readAt: () => 'now()' })
      .where('id = :id AND recipient_id = :me AND read_at IS NULL', {
        id,
        me: user.id,
      })
      .execute();
    const row = await this.notifications.findOne({
      where: { id, recipientId: user.id },
    });
    if (!row) throw notificationNotFound();
    return toNotificationDto(row);
  }

  async markAllRead(user: AuthUser): Promise<ReadAllResultDto> {
    const result = await this.notifications
      .createQueryBuilder()
      .update(Notification)
      .set({ readAt: () => 'now()' })
      .where('recipient_id = :me AND read_at IS NULL', { me: user.id })
      .execute();
    return { updated: result.affected ?? 0 };
  }
}
