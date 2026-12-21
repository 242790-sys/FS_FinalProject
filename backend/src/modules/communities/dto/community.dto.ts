import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';
import {
  CommunityMemberStatus,
  CommunityRole,
  CommunityVisibility,
} from '../community.enums';

/** Trims and collapses spaces, so "Book  club" and "Book club" are the same name. */
const oneLine = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : value;
const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

export class CreateCommunityDto {
  @Transform(oneLine)
  @IsString({ message: 'Name must be text.' })
  @MinLength(3, { message: 'Name needs at least 3 characters.' })
  @MaxLength(80, { message: 'Name can be at most 80 characters.' })
  // The web address is made from these.
  @Matches(/[a-z0-9]/i, { message: 'Name must contain a letter or digit.' })
  name: string;

  @Transform(trim)
  @IsString({ message: 'Description must be text.' })
  @IsNotEmpty({ message: 'Say what the community is about.' })
  @MaxLength(500, { message: 'Description can be at most 500 characters.' })
  description: string;

  /** The topic. Visibility is not accepted yet: private communities come in phase C3. */
  @IsUUID(undefined, { message: 'Choose a topic.' })
  categoryId: string;
}

/** Left out is fine, null is not (unlike @IsOptional). */
export const whenSent = () => ValidateIf((_o, v) => v !== undefined);

export class UpdateCommunityDto {
  @whenSent()
  @Transform(oneLine)
  @IsString({ message: 'Name must be text.' })
  @MinLength(3, { message: 'Name needs at least 3 characters.' })
  @MaxLength(80, { message: 'Name can be at most 80 characters.' })
  @Matches(/[a-z0-9]/i, { message: 'Name must contain a letter or digit.' })
  name?: string;

  @whenSent()
  @Transform(trim)
  @IsString({ message: 'Description must be text.' })
  @IsNotEmpty({ message: 'Say what the community is about.' })
  @MaxLength(500, { message: 'Description can be at most 500 characters.' })
  description?: string;

  @whenSent()
  @IsUUID(undefined, { message: 'Choose a topic.' })
  categoryId?: string;

  /** Site admins only. `false` opens an archived community again. */
  @whenSent()
  @IsBoolean({ message: 'archived must be true or false.' })
  archived?: boolean;
}

export class CommunityQueryDto extends PaginationQueryDto {
  /** Part of the name or description. */
  @IsOptional()
  @IsString({ message: 'q must be text.' })
  @MaxLength(100, { message: 'Search text can be at most 100 characters.' })
  q?: string;

  /** Category slug. */
  @IsOptional()
  @IsString({ message: 'topic must be text.' })
  @MaxLength(70, { message: 'topic can be at most 70 characters.' })
  topic?: string;

  /** "true": only communities the caller belongs to. Needs login. */
  @IsOptional()
  @IsIn(['true', 'false'], { message: 'joined must be true or false.' })
  joined?: 'true' | 'false';
}

export class CommunityMemberQueryDto extends PaginationQueryDto {
  /** Part of the person's name. */
  @IsOptional()
  @IsString({ message: 'q must be text.' })
  @MaxLength(100, { message: 'Search text can be at most 100 characters.' })
  q?: string;
}

export class ChangeMemberRoleDto {
  /** The administrator role is only ever handed over, see TransferCommunityDto. */
  @IsIn([CommunityRole.MODERATOR, CommunityRole.MEMBER], {
    message: 'role must be MODERATOR or MEMBER.',
  })
  role: CommunityRole.MODERATOR | CommunityRole.MEMBER;
}

export class TransferCommunityDto {
  @IsUUID(undefined, { message: 'Choose a member.' })
  userId: string;
}

// ── Responses ────────────────────────────────────────────────────────────────

export interface CommunityMemberDto {
  id: string;
  name: string;
  avatarUrl: string | null;
  role: CommunityRole;
  joinedAt: Date;
}

/** What anyone may know about a community, private ones included. */
export interface CommunitySummaryDto {
  id: string;
  name: string;
  slug: string;
  description: string;
  visibility: CommunityVisibility;
  topic: { id: string; name: string; slug: string };
  memberCount: number;
  /** Visible posts; null when the caller can't read the community. */
  postCount: number | null;
  archived: boolean;
  createdAt: Date;
  /** The caller's own membership, or null. */
  membership: { role: CommunityRole; status: CommunityMemberStatus } | null;
}

export interface CommunityDetailDto extends CommunitySummaryDto {
  /** Administrator first, then moderators. Empty when the caller can't read the community. */
  team: CommunityMemberDto[];
  /** For the interface only: every one of these is checked again by the endpoint itself. */
  can: {
    read: boolean;
    seeMembers: boolean;
    /** Write posts and comments. */
    takePart: boolean;
    /** Hide and restore posts and comments. */
    moderate: boolean;
    manage: boolean;
    archive: boolean;
  };
  /** Told to site admins only: the administrator's account is deactivated. */
  needsAdministrator: boolean;
}
