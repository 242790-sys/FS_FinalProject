import { Injectable } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { ArticleStatus } from '../../common/enums/article-status.enum';
import {
  applyWhere,
  assertDateRange,
  buildArticleFilters,
  normalizeSearchText,
} from '../articles/article-search';
import { SearchFacetsQueryDto } from '../articles/dto/article-query.dto';
import { Article } from '../articles/entities/article.entity';
import { AuthorSuggestionDto, SearchFacetsDto } from './dto/search.dto';

export const TAG_FACET_LIMIT = 15;
export const AUTHOR_FACET_LIMIT = 10;
export const AUTHOR_SUGGESTION_LIMIT = 10;

/** Escapes LIKE wildcards so a search for "50%" is literal. */
export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`);
}

@Injectable()
export class SearchService {
  constructor(
    @InjectRepository(Article) private readonly articles: Repository<Article>,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

  /**
   * Facet counts over the same result set as `GET /articles` with these filters
   * (published, not deleted). Three grouped queries, run in parallel.
   */
  async facets(query: SearchFacetsQueryDto): Promise<SearchFacetsDto> {
    assertDateRange(query.from, query.to);
    const where = buildArticleFilters({
      ...query,
      q: normalizeSearchText(query.q),
    });
    const base = () => applyWhere(this.articles.createQueryBuilder('a'), where);

    const [categories, tags, authors] = await Promise.all([
      base()
        .innerJoin('a.category', 'fc')
        .select('fc.slug', 'slug')
        .addSelect('fc.name', 'name')
        .addSelect('COUNT(*)::int', 'cnt')
        .groupBy('fc.id')
        .orderBy('cnt', 'DESC')
        .addOrderBy('fc.name', 'ASC')
        .getRawMany<{ slug: string; name: string; cnt: number }>(),
      base()
        .innerJoin('a.tags', 'ft')
        .select('ft.slug', 'slug')
        .addSelect('ft.name', 'name')
        .addSelect('COUNT(*)::int', 'cnt')
        .groupBy('ft.id')
        .orderBy('cnt', 'DESC')
        .addOrderBy('ft.name', 'ASC')
        .limit(TAG_FACET_LIMIT)
        .getRawMany<{ slug: string; name: string; cnt: number }>(),
      base()
        .innerJoin('a.author', 'fu')
        .select('fu.id', 'id')
        .addSelect('fu.name', 'name')
        .addSelect('COUNT(*)::int', 'cnt')
        .groupBy('fu.id')
        .orderBy('cnt', 'DESC')
        .addOrderBy('fu.name', 'ASC')
        .limit(AUTHOR_FACET_LIMIT)
        .getRawMany<{ id: string; name: string; cnt: number }>(),
    ]);

    return {
      categories: categories.map((r) => ({
        slug: r.slug,
        name: r.name,
        count: Number(r.cnt),
      })),
      tags: tags.map((r) => ({
        slug: r.slug,
        name: r.name,
        count: Number(r.cnt),
      })),
      authors: authors.map((r) => ({
        id: r.id,
        name: r.name,
        count: Number(r.cnt),
      })),
    };
  }

  /**
   * Author filter autocomplete: active users with at least one published article whose
   * name (any word) starts with `q`; most published first.
   */
  async authors(q?: string): Promise<AuthorSuggestionDto[]> {
    const prefix = q ? escapeLike(q.toLowerCase()) : '';
    const rows: {
      id: string;
      name: string;
      avatar_url: string | null;
      published_count: number;
    }[] = await this.dataSource.query(
      `SELECT u.id, u.name, u.avatar_url, COUNT(a.id)::int AS published_count
         FROM users u
         JOIN articles a ON a.author_id = u.id
                        AND a.status = $1
                        AND a.deleted_at IS NULL
        WHERE u.is_active
          AND ($2 = '' OR lower(u.name) LIKE $2 || '%' ESCAPE '\\'
                       OR lower(u.name) LIKE '% ' || $2 || '%' ESCAPE '\\')
        GROUP BY u.id
        ORDER BY published_count DESC, u.name ASC, u.id ASC
        LIMIT $3`,
      [ArticleStatus.PUBLISHED, prefix, AUTHOR_SUGGESTION_LIMIT],
    );
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      avatarUrl: r.avatar_url ?? null,
      publishedCount: Number(r.published_count),
    }));
  }
}
