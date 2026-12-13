import type { AdminAnalytics, AnalyticsRange, EditorAnalytics, WriterAnalytics } from '../types';
import { api } from './client';

/**
 * Counts a view of a published story (204). Public; the server sets a cookie and
 * de-duplicates, so callers fire and forget and ignore failures.
 */
export async function recordArticleView(articleId: string): Promise<void> {
  await api.post(`/articles/${encodeURIComponent(articleId)}/view`);
}

export async function getWriterAnalytics(
  range: AnalyticsRange,
  signal?: AbortSignal,
): Promise<WriterAnalytics> {
  const res = await api.get<WriterAnalytics>('/analytics/writer', { params: { range }, signal });
  return res.data;
}

export async function getEditorAnalytics(
  range: AnalyticsRange,
  signal?: AbortSignal,
): Promise<EditorAnalytics> {
  const res = await api.get<EditorAnalytics>('/analytics/editor', { params: { range }, signal });
  return res.data;
}

export async function getAdminAnalytics(
  range: AnalyticsRange,
  signal?: AbortSignal,
): Promise<AdminAnalytics> {
  const res = await api.get<AdminAnalytics>('/analytics/admin', { params: { range }, signal });
  return res.data;
}
