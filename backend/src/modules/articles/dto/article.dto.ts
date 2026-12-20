import { PaginationMeta } from '../../../common/dto/paginated-response.dto';
import { ArticleStatus } from '../../../common/enums/article-status.enum';
import { deriveExcerpt } from '../../../common/utils/html';
import { Article } from '../entities/article.entity';

export interface ArticleCategoryDto {
  id: string;
  name: string;
  slug: string;
}

export interface ArticleTagDto {
  id: string;
  name: string;
  slug: string;
}

export interface ArticleAuthorDto {
  id: string;
  name: string;
  avatarUrl: string | null;
}

/** List item: everything except the body. */
export interface ArticleSummaryDto {
  id: string;
  title: string;
  slug: string | null;
  /** The writer's excerpt, or the first ~200 characters of the body. */
  excerpt: string;
  coverImageUrl: string | null;
  status: ArticleStatus;
  readingMinutes: number;
  /** Latest version number (0 = no snapshot yet). */
  currentVersion: number;
  viewCount: number;
  likeCount: number;
  commentCount: number;
  category: ArticleCategoryDto | null;
  tags: ArticleTagDto[];
  author: ArticleAuthorDto;
  createdAt: Date;
  updatedAt: Date;
  submittedAt: Date | null;
  approvedAt: Date | null;
  publishedAt: Date | null;
}

/**
 * `GET /articles` item. With `q`, `headline` is a plain-text body snippet in which matches
 * are wrapped in « and » (no HTML); null when the body has no text.
 */
export interface ArticleListItemDto extends ArticleSummaryDto {
  headline?: string | null;
}

/** `GET /articles` response; `meta.query` is the normalised search text when `q` was given. */
export interface ArticleSearchResponse {
  data: ArticleListItemDto[];
  meta: PaginationMeta & { query?: string };
}

export interface ArticleDetailDto extends ArticleSummaryDto {
  bodyHtml: string;
}

/** `GET /articles/slug/:slug`: whether the caller likes / saved it (false when anonymous). */
export interface PublicArticleDetailDto extends ArticleDetailDto {
  likedByMe: boolean;
  savedByMe: boolean;
}

export function toArticleSummaryDto(a: Article): ArticleSummaryDto {
  return {
    id: a.id,
    title: a.title,
    slug: a.slug ?? null,
    excerpt: a.excerpt ? a.excerpt : deriveExcerpt(a.bodyText ?? ''),
    coverImageUrl: a.coverImageUrl ?? null,
    status: a.status,
    readingMinutes: a.readingMinutes,
    currentVersion: a.currentVersion ?? 0,
    viewCount: a.viewCount,
    likeCount: a.likeCount,
    commentCount: a.commentCount,
    category: a.category
      ? { id: a.category.id, name: a.category.name, slug: a.category.slug }
      : null,
    tags: [...(a.tags ?? [])]
      .sort((x, y) => x.name.localeCompare(y.name))
      .map((t) => ({ id: t.id, name: t.name, slug: t.slug })),
    author: {
      id: a.authorId,
      name: a.author?.name ?? '',
      avatarUrl: a.author?.avatarUrl ?? null,
    },
    createdAt: a.createdAt,
    updatedAt: a.updatedAt,
    submittedAt: a.submittedAt ?? null,
    approvedAt: a.approvedAt ?? null,
    publishedAt: a.publishedAt ?? null,
  };
}

export function toArticleDetailDto(a: Article): ArticleDetailDto {
  return { ...toArticleSummaryDto(a), bodyHtml: a.bodyHtml };
}
