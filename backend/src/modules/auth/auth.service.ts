import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, QueryFailedError, Repository } from 'typeorm';
import { AppConfig } from '../../config/configuration';
import { Role } from '../../common/enums/role.enum';
import { AppException } from '../../common/exceptions/app.exception';
import { JwtPayload } from '../../common/interfaces/auth-user.interface';
import {
  hashPassword,
  TIMING_DUMMY_HASH,
  verifyPassword,
} from '../../common/security/password';
import {
  ActivityAction,
  EntityType,
} from '../activity-logs/activity-log.constants';
import { ActivityLogService } from '../activity-logs/activity-logs.service';
import { toUserDto, UserDto } from '../users/dto/user.dto';
import { User } from '../users/entities/user.entity';
import { AuthSession } from './dto/auth-response.dto';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import {
  generateRefreshToken,
  hashesMatch,
  hashRefreshToken,
  parseRefreshToken,
} from './refresh-token';

const INVALID_CREDENTIALS = () =>
  new AppException(
    HttpStatus.UNAUTHORIZED,
    'INVALID_CREDENTIALS',
    'Email or password is incorrect.',
  );

const INVALID_REFRESH = () =>
  new AppException(
    HttpStatus.UNAUTHORIZED,
    'INVALID_REFRESH_TOKEN',
    'Your session has expired. Please log in again.',
  );

const ACCOUNT_DEACTIVATED = () =>
  new AppException(
    HttpStatus.FORBIDDEN,
    'ACCOUNT_DEACTIVATED',
    'This account has been deactivated. Contact an administrator if you think this is a mistake.',
  );

/** All columns, including the two secrets that are hidden by default. */
const WITH_SECRETS = {
  id: true,
  name: true,
  email: true,
  role: true,
  bio: true,
  avatarUrl: true,
  isActive: true,
  lastLoginAt: true,
  createdAt: true,
  updatedAt: true,
  passwordHash: true,
  refreshTokenHash: true,
} as const;

function isUniqueViolation(error: unknown): boolean {
  if (!(error instanceof QueryFailedError)) return false;
  const driverError: unknown = error.driverError;
  return (
    typeof driverError === 'object' &&
    driverError !== null &&
    (driverError as { code?: unknown }).code === '23505'
  );
}

@Injectable()
export class AuthService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly jwt: JwtService,
    private readonly config: ConfigService<AppConfig, true>,
    private readonly activityLogs: ActivityLogService,
  ) {}

  async register(dto: RegisterDto, ip?: string): Promise<UserDto> {
    const email = dto.email.trim().toLowerCase();
    const passwordHash = await hashPassword(dto.password);

    try {
      const user = await this.dataSource.transaction(async (manager) => {
        const repo = manager.getRepository(User);
        if (await repo.exists({ where: { email } })) {
          throw this.emailTaken();
        }
        const created = await repo.save(
          repo.create({
            name: dto.name.trim(),
            email,
            passwordHash,
            role: dto.role ?? Role.READER,
          }),
        );
        await this.activityLogs.record(
          {
            actorId: created.id,
            action: ActivityAction.USER_REGISTERED,
            entityType: EntityType.USER,
            entityId: created.id,
            metadata: { role: created.role },
            ipHash: this.activityLogs.hashIp(ip),
          },
          manager,
        );
        return created;
      });
      return toUserDto(user);
    } catch (error) {
      if (isUniqueViolation(error)) throw this.emailTaken();
      throw error;
    }
  }

  async login(dto: LoginDto, ip?: string): Promise<AuthSession> {
    const email = dto.email.trim().toLowerCase();
    const user = await this.users.findOne({
      where: { email },
      select: WITH_SECRETS,
    });
    const ipHash = this.activityLogs.hashIp(ip);

    if (!user) {
      // Spend the same time as a real comparison so unknown emails aren't detectable.
      await verifyPassword(dto.password, TIMING_DUMMY_HASH);
      await this.recordLoginFailure(null, 'UNKNOWN_EMAIL', ipHash);
      throw INVALID_CREDENTIALS();
    }
    if (!(await verifyPassword(dto.password, user.passwordHash))) {
      await this.recordLoginFailure(user.id, 'WRONG_PASSWORD', ipHash);
      throw INVALID_CREDENTIALS();
    }
    if (!user.isActive) {
      await this.recordLoginFailure(user.id, 'DEACTIVATED', ipHash);
      throw ACCOUNT_DEACTIVATED();
    }

    const { token, expiresAt } = generateRefreshToken(
      user.id,
      this.config.get('auth', { infer: true }).refreshTtlMs,
    );
    const lastLoginAt = new Date();
    await this.users.update(
      { id: user.id },
      { refreshTokenHash: this.hash(token), lastLoginAt },
    );
    user.lastLoginAt = lastLoginAt;

    await this.activityLogs.record({
      actorId: user.id,
      action: ActivityAction.USER_LOGIN,
      entityType: EntityType.USER,
      entityId: user.id,
      ipHash,
    });

    return {
      accessToken: await this.signAccessToken(user),
      user: toUserDto(user),
      refreshToken: token,
      refreshExpiresAt: expiresAt,
    };
  }

  /** Validates the refresh cookie, rotates it, and returns a new access token. */
  async refresh(rawToken: unknown): Promise<AuthSession> {
    const parsed = parseRefreshToken(rawToken);
    if (!parsed || parsed.expiresAt <= Date.now()) throw INVALID_REFRESH();

    const user = await this.users.findOne({
      where: { id: parsed.userId },
      select: WITH_SECRETS,
    });
    const presentedHash = this.hash(parsed.raw);
    if (
      !user ||
      !user.refreshTokenHash ||
      !hashesMatch(presentedHash, user.refreshTokenHash)
    ) {
      throw INVALID_REFRESH();
    }
    if (!user.isActive) {
      await this.users.update({ id: user.id }, { refreshTokenHash: null });
      throw ACCOUNT_DEACTIVATED();
    }

    const { token, expiresAt } = generateRefreshToken(
      user.id,
      this.config.get('auth', { infer: true }).refreshTtlMs,
    );
    // Guarded update: if another request already rotated this token, this one loses.
    const result = await this.users.update(
      { id: user.id, refreshTokenHash: user.refreshTokenHash },
      { refreshTokenHash: this.hash(token) },
    );
    if (!result.affected) throw INVALID_REFRESH();

    return {
      accessToken: await this.signAccessToken(user),
      user: toUserDto(user),
      refreshToken: token,
      refreshExpiresAt: expiresAt,
    };
  }

  /**
   * Audit a failed login. The typed email and password are never stored: an unknown
   * email is logged with no user at all (people sometimes type a password there).
   */
  private async recordLoginFailure(
    userId: string | null,
    reason: 'UNKNOWN_EMAIL' | 'WRONG_PASSWORD' | 'DEACTIVATED',
    ipHash: string | null,
  ): Promise<void> {
    await this.activityLogs.record({
      actorId: userId,
      action: ActivityAction.USER_LOGIN_FAILED,
      entityType: EntityType.USER,
      entityId: userId,
      metadata: { reason },
      ipHash,
    });
  }

  async logout(userId: string): Promise<void> {
    await this.users.update({ id: userId }, { refreshTokenHash: null });
  }

  async me(userId: string): Promise<UserDto> {
    const user = await this.users.findOne({ where: { id: userId } });
    if (!user) {
      throw new AppException(
        HttpStatus.UNAUTHORIZED,
        'UNAUTHORIZED',
        'Please log in to continue.',
      );
    }
    return toUserDto(user);
  }

  private signAccessToken(user: Pick<User, 'id' | 'role'>): Promise<string> {
    const payload: JwtPayload = { sub: user.id, role: user.role };
    return this.jwt.signAsync(payload);
  }

  private hash(token: string): string {
    return hashRefreshToken(
      token,
      this.config.get('auth', { infer: true }).refreshSecret,
    );
  }

  private emailTaken(): AppException {
    return new AppException(
      HttpStatus.CONFLICT,
      'EMAIL_TAKEN',
      'An account with this email already exists. Log in instead, or use a different email.',
      [{ field: 'email', message: 'This email is already registered.' }],
    );
  }
}
