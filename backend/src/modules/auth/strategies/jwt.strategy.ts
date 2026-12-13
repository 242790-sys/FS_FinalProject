import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { AppConfig } from '../../../config/configuration';
import { AppException } from '../../../common/exceptions/app.exception';
import {
  AuthUser,
  JwtPayload,
} from '../../../common/interfaces/auth-user.interface';
import { UsersService } from '../../users/users.service';

/**
 * Verifies the HS256 access token, then re-reads role and is_active (cached ≤ 30 s)
 * so role changes and deactivation take effect without waiting for the token to expire.
 */
@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    config: ConfigService<AppConfig, true>,
    private readonly usersService: UsersService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: config.get('auth', { infer: true }).accessSecret,
      algorithms: ['HS256'],
    });
  }

  async validate(payload: JwtPayload): Promise<AuthUser> {
    const state =
      typeof payload.sub === 'string'
        ? await this.usersService.getAuthState(payload.sub)
        : null;
    if (!state) {
      throw new AppException(
        HttpStatus.UNAUTHORIZED,
        'UNAUTHORIZED',
        'Please log in to continue.',
      );
    }
    if (!state.isActive) {
      throw new AppException(
        HttpStatus.UNAUTHORIZED,
        'ACCOUNT_DEACTIVATED',
        'This account has been deactivated. Contact an administrator if you think this is a mistake.',
      );
    }
    return { id: payload.sub, role: state.role };
  }
}
