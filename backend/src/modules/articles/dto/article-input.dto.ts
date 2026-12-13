import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { TAG_NAME_MAX } from '../../tags/tag-normalize';

const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

/** Raw HTML cap before sanitising (~200 KB); keeps abusive payloads out. */
export const BODY_HTML_MAX = 200_000;

/**
 * Fields a writer may send. `status`, `authorId`, `slug`, counters and dates are
 * deliberately absent: `forbidNonWhitelisted` turns them into a 400.
 */
export class CreateArticleDto {
  @Transform(trim)
  @IsString({ message: 'Title must be text.' })
  @IsNotEmpty({ message: 'Add a title.' })
  @MaxLength(150, { message: 'Title can be at most 150 characters.' })
  title: string;

  /** Send null or "" to clear. */
  @IsOptional()
  @Transform(trim)
  @ValidateIf((_o, v) => v !== null)
  @IsString({ message: 'Excerpt must be text.' })
  @MaxLength(300, { message: 'Excerpt can be at most 300 characters.' })
  excerpt?: string | null;

  @IsOptional()
  @IsString({ message: 'Body must be HTML text.' })
  @MaxLength(BODY_HTML_MAX, { message: 'The body is too long.' })
  bodyHtml?: string;

  /** Send null to clear. */
  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsUUID('all', { message: 'categoryId must be a category id.' })
  categoryId?: string | null;

  /** Free-text tags; normalised and limited to 5 distinct in the service (TOO_MANY_TAGS). */
  @IsOptional()
  @IsArray({ message: 'Tags must be a list.' })
  @ArrayMaxSize(50, { message: 'Too many tags.' })
  @IsString({ each: true, message: 'Each tag must be text.' })
  @MaxLength(TAG_NAME_MAX, {
    each: true,
    message: `Each tag can be at most ${TAG_NAME_MAX} characters.`,
  })
  tags?: string[];
}

/** Same fields as create, all optional. */
export class UpdateArticleDto {
  @IsOptional()
  @Transform(trim)
  @IsString({ message: 'Title must be text.' })
  @IsNotEmpty({ message: 'Title cannot be empty.' })
  @MaxLength(150, { message: 'Title can be at most 150 characters.' })
  title?: string;

  @IsOptional()
  @Transform(trim)
  @ValidateIf((_o, v) => v !== null)
  @IsString({ message: 'Excerpt must be text.' })
  @MaxLength(300, { message: 'Excerpt can be at most 300 characters.' })
  excerpt?: string | null;

  @IsOptional()
  @IsString({ message: 'Body must be HTML text.' })
  @MaxLength(BODY_HTML_MAX, { message: 'The body is too long.' })
  bodyHtml?: string;

  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsUUID('all', { message: 'categoryId must be a category id.' })
  categoryId?: string | null;

  @IsOptional()
  @IsArray({ message: 'Tags must be a list.' })
  @ArrayMaxSize(50, { message: 'Too many tags.' })
  @IsString({ each: true, message: 'Each tag must be text.' })
  @MaxLength(TAG_NAME_MAX, {
    each: true,
    message: `Each tag can be at most ${TAG_NAME_MAX} characters.`,
  })
  tags?: string[];
}
