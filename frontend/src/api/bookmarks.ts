import type { ArticleSummary, Paginated } from '../types';
import { api } from './client';

/** The caller's saved stories, last saved first. */
export async function listBookmarks(query: {
  page?: number;
  limit?: number;
}): Promise<Paginated<ArticleSummary>> {
  const res = await api.get<Paginated<ArticleSummary>>('/me/bookmarks', { params: query });
  return res.data;
}

/** Save a story to the Library (idempotent). */
export async function saveArticle(id: string): Promise<void> {
  await api.post(`/articles/${encodeURIComponent(id)}/bookmark`);
}

/** Remove a story from the Library (idempotent). */
export async function unsaveArticle(id: string): Promise<void> {
  await api.delete(`/articles/${encodeURIComponent(id)}/bookmark`);
}
