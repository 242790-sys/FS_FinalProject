import { Role } from '../enums/role.enum';

/** What JwtStrategy attaches to `request.user` (role re-read from the DB). */
export interface AuthUser {
  id: string;
  role: Role;
}

export interface JwtPayload {
  sub: string;
  role: Role;
}
