import { Transform } from 'class-transformer';
import {
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { Category } from '../entities/category.entity';

const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;
const trimLower = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;

export class CreateCategoryDto {
  @Transform(trim)
  @IsString({ message: 'Name must be text.' })
  @IsNotEmpty({ message: 'Name cannot be empty.' })
  @MaxLength(60, { message: 'Name can be at most 60 characters.' })
  name: string;

  /** Send null or "" to clear. */
  @IsOptional()
  @Transform(trim)
  @ValidateIf((_o, v) => v !== null)
  @IsString({ message: 'Description must be text.' })
  @MaxLength(300, { message: 'Description can be at most 300 characters.' })
  description?: string | null;

  /** AI model label, e.g. "tech". Send null or "" to clear. */
  @IsOptional()
  @Transform(trimLower)
  @ValidateIf((_o, v) => v !== null && v !== '')
  @IsString({ message: 'AI label must be text.' })
  @MaxLength(60, { message: 'AI label can be at most 60 characters.' })
  @Matches(/^[a-z0-9_-]+$/, {
    message: 'AI label may only use lowercase letters, digits, - and _.',
  })
  aiLabel?: string | null;
}

export class UpdateCategoryDto {
  @IsOptional()
  @Transform(trim)
  @IsString({ message: 'Name must be text.' })
  @IsNotEmpty({ message: 'Name cannot be empty.' })
  @MaxLength(60, { message: 'Name can be at most 60 characters.' })
  name?: string;

  @IsOptional()
  @Transform(trim)
  @ValidateIf((_o, v) => v !== null)
  @IsString({ message: 'Description must be text.' })
  @MaxLength(300, { message: 'Description can be at most 300 characters.' })
  description?: string | null;

  @IsOptional()
  @Transform(trimLower)
  @ValidateIf((_o, v) => v !== null && v !== '')
  @IsString({ message: 'AI label must be text.' })
  @MaxLength(60, { message: 'AI label can be at most 60 characters.' })
  @Matches(/^[a-z0-9_-]+$/, {
    message: 'AI label may only use lowercase letters, digits, - and _.',
  })
  aiLabel?: string | null;
}

export interface CategoryDto {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  aiLabel: string | null;
  /** Number of PUBLISHED, non-deleted articles. */
  publishedCount: number;
  createdAt: Date;
  updatedAt: Date;
}

export function toCategoryDto(c: Category, publishedCount = 0): CategoryDto {
  return {
    id: c.id,
    name: c.name,
    slug: c.slug,
    description: c.description ?? null,
    aiLabel: c.aiLabel ?? null,
    publishedCount,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
  };
}
