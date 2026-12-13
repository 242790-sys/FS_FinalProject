import type {
  ArticleDetail,
  ArticleInput,
  ArticleSort,
  ArticleStatus,
  ArticleSummary,
  Paginated,
  TagMode,
} from '../types';
import { api } from './client';

export interface ArticleListQuery {
  category?: string;
  /** Tag slugs. */
  tags?: string[];
  /** With several tags: `all` = stories with every tag, `any` (default) = at least one. */
  tagMode?: TagMode;
  author?: string;
  from?: string;
  to?: string;
  sort?: ArticleSort;
  q?: string;
  page?: number;
  limit?: number;
}

export function clean(params: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(params).filter(([, v]) => v !== '' && v !== undefined && v !== null),
  );
}

/** Query-string params for `GET /articles` (tags joined with commas, blanks dropped). */
export function articleListParams(query: ArticleListQuery): Record<string, unknown> {
  const { tags, tagMode, ...rest } = query;
  const hasTags = !!tags?.length;
  return clean({
    ...rest,
    tags: hasTags ? tags.join(',') : undefined,
    tagMode: hasTags && tagMode === 'all' ? 'all' : undefined,
  });
}

/** Published articles (public feed, topic pages, search). */
export async function listArticles(
  query: ArticleListQuery = {},
  signal?: AbortSignal,
): Promise<Paginated<ArticleSummary>> {
  const res = await api.get<Paginated<ArticleSummary>>('/articles', {
    params: articleListParams(query),
    signal,
  });
  return res.data;
}

export async function getArticleBySlug(slug: string): Promise<ArticleDetail> {
  const res = await api.get<ArticleDetail>(`/articles/slug/${encodeURIComponent(slug)}`);
  return res.data;
}

/** Any status; author, editors and admins only. */
export async function getArticle(id: string): Promise<ArticleDetail> {
  const res = await api.get<ArticleDetail>(`/articles/${encodeURIComponent(id)}`);
  return res.data;
}

export async function listMyArticles(query: {
  status: ArticleStatus[];
  page?: number;
  limit?: number;
}): Promise<Paginated<ArticleSummary>> {
  const res = await api.get<Paginated<ArticleSummary>>('/me/articles', {
    params: clean({ status: query.status.join(','), page: query.page, limit: query.limit }),
  });
  return res.data;
}

export async function createArticle(input: ArticleInput): Promise<ArticleDetail> {
  const res = await api.post<ArticleDetail>('/articles', input);
  return res.data;
}

export async function updateArticle(id: string, input: ArticleInput): Promise<ArticleDetail> {
  const res = await api.patch<ArticleDetail>(`/articles/${encodeURIComponent(id)}`, input);
  return res.data;
}

export async function deleteArticle(id: string): Promise<void> {
  await api.delete(`/articles/${encodeURIComponent(id)}`);
}

export async function uploadCover(id: string, file: File): Promise<ArticleDetail> {
  const form = new FormData();
  form.append('file', file);
  const res = await api.post<ArticleDetail>(`/articles/${encodeURIComponent(id)}/cover`, form, {
    // axios drops this header for FormData so the browser adds the multipart boundary.
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  return res.data;
}

/** Like a story (idempotent). */
export async function likeArticle(id: string): Promise<void> {
  await api.post(`/articles/${encodeURIComponent(id)}/like`);
}

/** Remove the caller's like (idempotent). */
export async function unlikeArticle(id: string): Promise<void> {
  await api.delete(`/articles/${encodeURIComponent(id)}/like`);
}
