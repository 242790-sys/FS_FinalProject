import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import {
  paginate,
  PaginatedResponse,
} from '../../common/dto/paginated-response.dto';
import { Role } from '../../common/enums/role.enum';
import { AppException } from '../../common/exceptions/app.exception';
import { hashPassword, verifyPassword } from '../../common/security/password';
import {
  ActivityAction,
  EntityType,
} from '../activity-logs/activity-log.constants';
import { ActivityLogService } from '../activity-logs/activity-logs.service';
import { AuthState, AuthStateCache } from './auth-state.cache';
import { AdminUsersQueryDto } from './dto/admin-users-query.dto';
import { ChangePasswordDto } from './dto/change-password.dto';
import { UpdateMeDto } from './dto/update-me.dto';
import {
  PublicProfileDto,
  toPublicProfileDto,
  toUserDto,
  UserDto,
} from './dto/user.dto';
import { User } from './entities/user.entity';

function userNotFound(): AppException {
  return new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'User not found.');
}

/** Escapes LIKE wildcards so a search for "50%" is literal. */
function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`);
}

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly activityLogs: ActivityLogService,
    private readonly authStateCache: AuthStateCache,
  ) {}

  async getById(id: string): Promise<UserDto> {
    const user = await this.users.findOne({ where: { id } });
    if (!user) throw userNotFound();
    return toUserDto(user);
  }

  /** Used by JwtStrategy on every authenticated request (cached up to 30 s). */
  async getAuthState(id: string): Promise<AuthState | null> {
    const cached = this.authStateCache.get(id);
    if (cached) return cached;
    const user = await this.users.findOne({
      where: { id },
      select: { id: true, role: true, isActive: true },
    });
    if (!user) return null;
    const state: AuthState = { role: user.role, isActive: user.isActive };
    this.authStateCache.set(id, state);
    return state;
  }

  async updateMe(id: string, dto: UpdateMeDto): Promise<UserDto> {
    const user = await this.users.findOne({ where: { id } });
    if (!user) throw userNotFound();
    if (dto.name !== undefined) user.name = dto.name;
    if (dto.bio !== undefined) user.bio = dto.bio ? dto.bio : null;
    const saved = await this.users.save(user);
    return toUserDto(saved);
  }

  /**
   * Changes the caller's password. The current session is kept (the refresh token is
   * not revoked) so the user is not logged out on the device they used to change it.
   */
  async changePassword(id: string, dto: ChangePasswordDto): Promise<void> {
    const user = await this.users.findOne({
      where: { id },
      select: { id: true, passwordHash: true },
    });
    if (!user) throw userNotFound();

    const ok = await verifyPassword(dto.currentPassword, user.passwordHash);
    if (!ok) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'INVALID_CURRENT_PASSWORD',
        'Your current password is incorrect.',
        [
          {
            field: 'currentPassword',
            message: 'Current password is incorrect.',
          },
        ],
      );
    }
    if (dto.currentPassword === dto.newPassword) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'VALIDATION_ERROR',
        'Choose a new password that is different from your current one.',
        [
          {
            field: 'newPassword',
            message: 'Must differ from the current password.',
          },
        ],
      );
    }

    const passwordHash = await hashPassword(dto.newPassword);
    await this.dataSource.transaction(async (manager) => {
      await manager.getRepository(User).update({ id }, { passwordHash });
      await this.activityLogs.record(
        {
          actorId: id,
          action: ActivityAction.USER_PASSWORD_CHANGED,
          entityType: EntityType.USER,
          entityId: id,
        },
        manager,
      );
    });
  }

  /** Public fields only; 404 when the user is missing or deactivated. */
  async getPublicProfile(id: string): Promise<PublicProfileDto> {
    const user = await this.users.findOne({ where: { id } });
    if (!user || !user.isActive) throw userNotFound();
    const rows: { n: number }[] = await this.dataSource.query(
      `SELECT COUNT(*)::int AS n FROM articles
        WHERE author_id = $1 AND status = 'PUBLISHED' AND deleted_at IS NULL`,
      [id],
    );
    return toPublicProfileDto(user, Number(rows[0]?.n ?? 0));
  }

  async adminList(
    query: AdminUsersQueryDto,
  ): Promise<PaginatedResponse<UserDto>> {
    const qb = this.users
      .createQueryBuilder('u')
      .orderBy('u.createdAt', 'DESC')
      .addOrderBy('u.id', 'ASC')
      .skip((query.page - 1) * query.limit)
      .take(query.limit);

    if (query.search) {
      qb.andWhere(
        "(u.name ILIKE :search ESCAPE '\\' OR u.email ILIKE :search ESCAPE '\\')",
        {
          search: `%${escapeLike(query.search)}%`,
        },
      );
    }
    if (query.role) qb.andWhere('u.role = :role', { role: query.role });
    if (query.isActive !== undefined) {
      qb.andWhere('u.isActive = :isActive', { isActive: query.isActive });
    }

    const [rows, total] = await qb.getManyAndCount();
    return paginate(rows.map(toUserDto), total, query.page, query.limit);
  }

  /** Changes a user's role and logs it in one transaction; the target must log in again. */
  async changeRole(
    adminId: string,
    targetId: string,
    role: Role,
  ): Promise<UserDto> {
    if (adminId === targetId) {
      throw new AppException(
        HttpStatus.FORBIDDEN,
        'CANNOT_CHANGE_OWN_ROLE',
        "You can't change your own role. Ask another admin to do it.",
      );
    }

    const result = await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(User);
      const user = await repo.findOne({
        where: { id: targetId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!user) throw userNotFound();
      if (user.role === role) return user;

      const from = user.role;
      user.role = role;
      await repo.update({ id: targetId }, { role, refreshTokenHash: null });
      await this.activityLogs.record(
        {
          actorId: adminId,
          action: ActivityAction.USER_ROLE_CHANGED,
          entityType: EntityType.USER,
          entityId: targetId,
          metadata: { from, to: role },
        },
        manager,
      );
      return user;
    });

    this.authStateCache.invalidate(targetId);
    return toUserDto(result);
  }

  /** Deactivates or reactivates a user (logged); deactivation revokes their session. */
  async changeStatus(
    adminId: string,
    targetId: string,
    isActive: boolean,
  ): Promise<UserDto> {
    if (adminId === targetId) {
      throw new AppException(
        HttpStatus.FORBIDDEN,
        'CANNOT_CHANGE_OWN_STATUS',
        "You can't deactivate your own account. Ask another admin to do it.",
      );
    }

    const result = await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(User);
      const user = await repo.findOne({
        where: { id: targetId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!user) throw userNotFound();
      if (user.isActive === isActive) return user;

      user.isActive = isActive;
      await repo.update(
        { id: targetId },
        isActive ? { isActive } : { isActive, refreshTokenHash: null },
      );
      await this.activityLogs.record(
        {
          actorId: adminId,
          action: isActive
            ? ActivityAction.USER_REACTIVATED
            : ActivityAction.USER_DEACTIVATED,
          entityType: EntityType.USER,
          entityId: targetId,
        },
        manager,
      );
      return user;
    });

    this.authStateCache.invalidate(targetId);
    return toUserDto(result);
  }
}
