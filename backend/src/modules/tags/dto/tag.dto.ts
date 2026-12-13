import { Transform, Type } from 'class-transformer';
import {
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { Tag } from '../entities/tag.entity';
import { TAG_NAME_MAX } from '../tag-normalize';

const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

export class TagSearchQueryDto {
  /** Prefix typed in the tag input. Empty → most used tags. */
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(TAG_NAME_MAX, {
    message: `q can be at most ${TAG_NAME_MAX} characters.`,
  })
  q?: string;
}

export class PopularTagsQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'limit must be a whole number.' })
  @Min(1, { message: 'limit must be 1 or more.' })
  @Max(50, { message: 'limit can be at most 50.' })
  limit: number = 20;
}

export class RenameTagDto {
  @Transform(trim)
  @IsString({ message: 'Name must be text.' })
  @IsNotEmpty({ message: 'Name cannot be empty.' })
  @MaxLength(TAG_NAME_MAX, {
    message: `Name can be at most ${TAG_NAME_MAX} characters.`,
  })
  name: string;
}

export interface TagDto {
  id: string;
  name: string;
  slug: string;
}

export interface TagWithCountDto extends TagDto {
  /** Published, non-deleted articles with this tag. */
  articleCount: number;
}

export function toTagDto(tag: Tag): TagDto {
  return { id: tag.id, name: tag.name, slug: tag.slug };
}
