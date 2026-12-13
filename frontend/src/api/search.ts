import type { AuthorOption, SearchFacets, SearchResults } from '../types';
import { api } from './client';
import { articleListParams, clean, type ArticleListQuery } from './articles';

/**
 * Full-text search over published stories (`GET /articles?q=…`). Results may carry a
 * `headline` with matches wrapped in « » markers; render it with `<Highlight>`.
 */
export async function searchArticles(
  query: ArticleListQuery,
  signal?: AbortSignal,
): Promise<SearchResults> {
  const res = await api.get<SearchResults>('/articles', {
    params: articleListParams(query),
    signal,
  });
  return res.data;
}

export type FacetQuery = Omit<ArticleListQuery, 'sort' | 'page' | 'limit'>;

/** Category, tag and author counts for the current query and filters. */
export async function getSearchFacets(
  query: FacetQuery,
  signal?: AbortSignal,
): Promise<SearchFacets> {
  const res = await api.get<SearchFacets>('/search/facets', {
    params: articleListParams(query),
    signal,
  });
  const data = res.data;
  return {
    categories: data?.categories ?? [],
    tags: data?.tags ?? [],
    authors: data?.authors ?? [],
  };
}

/** Authors with published stories whose name matches `q` (top 10). */
export async function searchAuthors(q: string, signal?: AbortSignal): Promise<AuthorOption[]> {
  const res = await api.get<AuthorOption[]>('/authors', { params: clean({ q }), signal });
  return res.data;
}
