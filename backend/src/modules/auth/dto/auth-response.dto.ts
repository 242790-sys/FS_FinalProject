import { UserDto } from '../../users/dto/user.dto';

/** Body of POST /auth/login and POST /auth/refresh. */
export interface AuthResponseDto {
  accessToken: string;
  user: UserDto;
}

/** Internal result: the refresh token goes into a cookie, never the body. */
export interface AuthSession extends AuthResponseDto {
  refreshToken: string;
  refreshExpiresAt: Date;
}
