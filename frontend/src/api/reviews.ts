import type {
  ArticleDetail,
  ArticleSummary,
  Paginated,
  Review,
  ReviewInput,
  ReviewQueueItem,
} from '../types';
import { api } from './client';

const enc = encodeURIComponent;

/**
 * DRAFT → UNDER_REVIEW (author only). 422 `ARTICLE_INCOMPLETE` lists the missing
 * pieces in `details`; 409 `INVALID_TRANSITION` if the story isn't a draft.
 */
export async function submitArticle(id: string): Promise<ArticleDetail> {
  const res = await api.post<ArticleDetail>(`/articles/${enc(id)}/submit`);
  return res.data;
}

/** UNDER_REVIEW articles, oldest submission first, excluding the caller's own. */
export async function getReviewQueue(
  query: { page?: number; limit?: number } = {},
): Promise<Paginated<ReviewQueueItem>> {
  const res = await api.get<Paginated<ReviewQueueItem>>('/reviews/queue', { params: query });
  return res.data;
}

/** Records that this editor opened the review (notifies the author once). No status change. */
export async function startReview(id: string): Promise<void> {
  await api.post(`/articles/${enc(id)}/review/start`);
}

/** Approve, request changes or reject. `publish: true` with APPROVED publishes too. */
export async function reviewArticle(id: string, input: ReviewInput): Promise<ArticleDetail> {
  const res = await api.post<ArticleDetail>(`/articles/${enc(id)}/review`, input);
  return res.data;
}

/** Review history, newest first. */
export async function listReviews(id: string): Promise<Review[]> {
  const res = await api.get<Review[]>(`/articles/${enc(id)}/reviews`);
  return res.data;
}

/** APPROVED articles waiting to go live. */
export async function getPublishQueue(
  query: { page?: number; limit?: number } = {},
): Promise<Paginated<ArticleSummary>> {
  const res = await api.get<Paginated<ArticleSummary>>('/reviews/publish-queue', {
    params: query,
  });
  return res.data;
}

/** APPROVED → PUBLISHED. The response has the new slug. */
export async function publishArticle(id: string): Promise<ArticleDetail> {
  const res = await api.post<ArticleDetail>(`/articles/${enc(id)}/publish`);
  return res.data;
}
