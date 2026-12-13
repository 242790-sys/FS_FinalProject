import { AxiosError } from 'axios';
import type { ArticleDetail, ArticleStatus, Paginated, Review } from '../types';

export function makeArticle(overrides: Partial<ArticleDetail> = {}): ArticleDetail {
  return {
    id: 'art-1',
    title: 'Learning to read slowly',
    slug: 'learning-to-read-slowly',
    excerpt: 'Why the best stories reward a second pass.',
    coverImageUrl: null,
    status: 'PUBLISHED' as ArticleStatus,
    readingMinutes: 4,
    viewCount: 120,
    likeCount: 1,
    commentCount: 3,
    category: { id: 'cat-1', name: 'Culture', slug: 'culture' },
    tags: [{ id: 'tag-1', name: 'reading', slug: 'reading' }],
    author: { id: 'writer-1', name: 'Ada Writer', avatarUrl: null },
    createdAt: '2026-12-01T10:00:00Z',
    updatedAt: '2026-12-02T10:00:00Z',
    submittedAt: null,
    publishedAt: '2026-12-03T10:00:00Z',
    currentVersion: 1,
    bodyHtml: '<p>Hello world</p>',
    ...overrides,
  };
}

export function page<T>(data: T[], pageNo = 1, totalPages = 1): Paginated<T> {
  return { data, meta: { page: pageNo, limit: 10, total: data.length, totalPages } };
}

export function httpError(status: number, error = 'X', message = 'Request failed') {
  return new AxiosError('Request failed', 'ERR_BAD_REQUEST', undefined, null, {
    status,
    statusText: '',
    headers: {},
    config: {} as never,
    data: { statusCode: status, error, message, path: '/api/v1', timestamp: '' },
  });
}

/** A promise you resolve or reject from the test. */
export function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

export function makeReview(overrides: Partial<Review> = {}): Review {
  return {
    id: 'rv-1',
    decision: 'CHANGES_REQUESTED',
    feedback: 'Add a source for the second claim.',
    reviewer: { id: 'editor-1', name: 'Eve Editor' },
    versionNumber: 1,
    createdAt: '2026-12-06T10:00:00Z',
    ...overrides,
  };
}

/** An axios-style error carrying `details` (e.g. a 422 from submit). */
export function httpErrorWithDetails(
  status: number,
  error: string,
  details: { field: string; message: string }[],
  message = 'Request failed',
) {
  const err = httpError(status, error, message);
  (err.response!.data as { details?: unknown }).details = details;
  return err;
}
