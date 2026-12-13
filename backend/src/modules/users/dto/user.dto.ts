import { Role } from '../../../common/enums/role.enum';
import { User } from '../entities/user.entity';

/** The only user shape the API returns to its owner or an admin. Never includes hashes. */
export interface UserDto {
  id: string;
  name: string;
  email: string;
  role: Role;
  bio: string | null;
  avatarUrl: string | null;
  isActive: boolean;
  createdAt: Date;
  lastLoginAt: Date | null;
}

/** Fields anyone may see on a profile page (`GET /users/:id/profile`). */
export interface PublicProfileDto {
  id: string;
  name: string;
  bio: string | null;
  avatarUrl: string | null;
  role: Role;
  /** Published, not deleted articles. The list itself is `GET /articles?author=:id`. */
  publishedCount: number;
  joinedAt: Date;
}

export function toUserDto(user: User): UserDto {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    bio: user.bio ?? null,
    avatarUrl: user.avatarUrl ?? null,
    isActive: user.isActive,
    createdAt: user.createdAt,
    lastLoginAt: user.lastLoginAt ?? null,
  };
}

export function toPublicProfileDto(
  user: User,
  publishedCount: number,
): PublicProfileDto {
  return {
    id: user.id,
    name: user.name,
    bio: user.bio ?? null,
    avatarUrl: user.avatarUrl ?? null,
    role: user.role,
    publishedCount,
    joinedAt: user.createdAt,
  };
}
