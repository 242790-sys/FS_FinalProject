import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsEnum,
  IsIn,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';
import { ArticleStatus } from '../../../common/enums/article-status.enum';
import { cleanSearchText, SEARCH_MAX_LENGTH } from '../article-search';

const csv =
  (upper = false) =>
  ({ value }: { value: unknown }): unknown => {
    if (typeof value !== 'string') return value;
    const parts = value
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => (upper ? s.toUpperCase() : s.toLowerCase()));
    return [...new Set(parts)];
  };

const searchText = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? cleanSearchText(value) : value;

/** Trimmed and lower-cased; an empty value counts as "not given". */
const lowerTrim = ({ value }: { value: unknown }): unknown => {
  if (typeof value !== 'string') return value;
  const v = value.trim().toLowerCase();
  return v === '' ? undefined : v;
};

/** Empty query-string values (`?from=`) count as "not given". */
const emptyToUndefined = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

export const ARTICLE_SORTS = [
  'newest',
  'oldest',
  'popular',
  'relevance',
] as const;
export type ArticleSort = (typeof ARTICLE_SORTS)[number];

export const TAG_MODES = ['any', 'all'] as const;
export type TagMode = (typeof TAG_MODES)[number];

export const MAX_FILTER_TAGS = 10;

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * Filters shared by `GET /articles` and `GET /search/facets` (FR-08). Extends pagination
 * so both endpoints accept the same query string.
 */
export class ArticleFilterQueryDto extends PaginationQueryDto {
  /**
   * Full-text search over title, excerpt and body (web-search syntax: "a phrase", -word, or).
   * Trimmed; an empty value is ignored.
   */
  @IsOptional()
  @Transform(searchText)
  @IsString()
  @MaxLength(SEARCH_MAX_LENGTH, {
    message: `Search can be at most ${SEARCH_MAX_LENGTH} characters.`,
  })
  q?: string;

  /** Category slug. An unknown slug matches nothing. */
  @IsOptional()
  @Transform(lowerTrim)
  @IsString()
  @MaxLength(80)
  @Matches(SLUG, { message: 'category must be a category slug.' })
  category?: string;

  /** Comma-separated tag slugs (up to 10). Unknown slugs match nothing. */
  @IsOptional()
  @Transform(csv())
  @IsArray()
  @ArrayMaxSize(MAX_FILTER_TAGS, {
    message: `Filter by at most ${MAX_FILTER_TAGS} tags.`,
  })
  @MaxLength(80, { each: true })
  @Matches(SLUG, { each: true, message: 'tags must be tag slugs.' })
  tags?: string[];

  /** `any` (default): at least one of the tags; `all`: every tag. */
  @IsOptional()
  @Transform(lowerTrim)
  @IsIn(TAG_MODES, { message: 'tagMode must be any or all.' })
  tagMode?: TagMode;

  /** Author id. */
  @IsOptional()
  @Transform(emptyToUndefined)
  @IsUUID('all', { message: 'author must be a user id.' })
  author?: string;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsISO8601(
    { strict: true },
    { message: 'from must be a date like 2026-12-01.' },
  )
  from?: string;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsISO8601(
    { strict: true },
    { message: 'to must be a date like 2026-12-31.' },
  )
  to?: string;

  /** Allow-listed; defaults to relevance with `q`, else newest. */
  @IsOptional()
  @Transform(lowerTrim)
  @IsIn(ARTICLE_SORTS, {
    message: 'sort must be newest, oldest, popular or relevance.',
  })
  sort?: ArticleSort;
}

/** `GET /articles` (FR-08). */
export class PublicArticlesQueryDto extends ArticleFilterQueryDto {}

/** `GET /search/facets`: the same query string; page, limit and sort are ignored. */
export class SearchFacetsQueryDto extends ArticleFilterQueryDto {}

/** `GET /me/articles`. */
export class MyArticlesQueryDto extends PaginationQueryDto {
  /** Comma-separated statuses, e.g. `DRAFT,CHANGES_REQUESTED`. */
  @IsOptional()
  @Transform(csv(true))
  @IsArray()
  @IsEnum(ArticleStatus, {
    each: true,
    message:
      'status must be DRAFT, UNDER_REVIEW, CHANGES_REQUESTED, APPROVED, PUBLISHED or REJECTED.',
  })
  status?: ArticleStatus[];
}
