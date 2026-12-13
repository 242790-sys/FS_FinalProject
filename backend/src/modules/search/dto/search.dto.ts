import { Transform } from 'class-transformer';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import { cleanSearchText } from '../../articles/article-search';

export interface CategoryFacetDto {
  slug: string;
  name: string;
  count: number;
}

export interface TagFacetDto {
  slug: string;
  name: string;
  count: number;
}

export interface AuthorFacetDto {
  id: string;
  name: string;
  count: number;
}

/** `GET /search/facets`: counts over the current result set. */
export interface SearchFacetsDto {
  categories: CategoryFacetDto[];
  /** Top 15 by count. */
  tags: TagFacetDto[];
  /** Top 10 by count. */
  authors: AuthorFacetDto[];
}

/** `GET /authors` item (author filter autocomplete). */
export interface AuthorSuggestionDto {
  id: string;
  name: string;
  avatarUrl: string | null;
  publishedCount: number;
}

export class AuthorsQueryDto {
  /** Name prefix (any word of the name); empty → the most published authors. */
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? cleanSearchText(value) : value,
  )
  @IsString()
  @MaxLength(80, { message: 'q can be at most 80 characters.' })
  q?: string;
}
