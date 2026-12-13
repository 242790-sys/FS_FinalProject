import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';

const upper = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim().toUpperCase() : value;

/** `?action=A&action=B` or `?action=A,B` → ['A', 'B'] (upper-cased, blanks dropped). */
const actionList = ({ value }: { value: unknown }): unknown => {
  const raw: unknown[] = Array.isArray(value) ? value : [value];
  if (!raw.every((v) => typeof v === 'string')) return value;
  const list = raw
    .flatMap((v) => v.split(','))
    .map((v) => v.trim().toUpperCase())
    .filter(Boolean);
  return [...new Set(list)];
};

export class ActivityLogQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsUUID('all', { message: 'actor must be a user id.' })
  actor?: string;

  /** One or more action codes: repeat the parameter or separate with commas. */
  @IsOptional()
  @Transform(actionList)
  @IsArray({ message: 'action must be one or more action codes.' })
  @ArrayMaxSize(30, { message: 'action can list at most 30 codes.' })
  @IsString({ each: true })
  @MaxLength(50, { each: true })
  @Matches(/^[A-Z_]+$/, {
    each: true,
    message: 'action must look like USER_LOGIN.',
  })
  action?: string[];

  @IsOptional()
  @Transform(upper)
  @IsString()
  @MaxLength(30)
  @Matches(/^[A-Z_]+$/, { message: 'entityType must look like USER.' })
  entityType?: string;

  @IsOptional()
  @IsUUID('all', { message: 'entityId must be an id.' })
  entityId?: string;

  @IsOptional()
  @IsISO8601({}, { message: 'from must be a date like 2026-12-01.' })
  from?: string;

  @IsOptional()
  @IsISO8601({}, { message: 'to must be a date like 2026-12-31.' })
  to?: string;
}
