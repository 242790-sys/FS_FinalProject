import type {
  CommentDto,
  CommentInput,
  CommentState,
  ModerationComment,
  Paginated,
} from '../types';
import { api } from './client';

const enc = encodeURIComponent;

/** Public comments on a published story, newest first, each with its replies. */
export async function listComments(
  articleId: string,
  query: { page?: number; limit?: number } = {},
): Promise<Paginated<CommentDto>> {
  const res = await api.get<Paginated<CommentDto>>(`/articles/${enc(articleId)}/comments`, {
    params: query,
  });
  return res.data;
}

/** 409 `COMMENTS_CLOSED`, 400 `INVALID_PARENT`, 429 when posting too fast. */
export async function postComment(articleId: string, input: CommentInput): Promise<CommentDto> {
  const res = await api.post<CommentDto>(`/articles/${enc(articleId)}/comments`, input);
  return res.data;
}

/**
 * EDITORIAL thread between the author and editors. Accepts either a plain array or a
 * paginated body, so the screen doesn't depend on which one the server sends.
 */
export async function listFeedback(articleId: string): Promise<CommentDto[]> {
  const res = await api.get<CommentDto[] | Paginated<CommentDto>>(
    `/articles/${enc(articleId)}/feedback`,
    { params: { limit: 50 } },
  );
  return Array.isArray(res.data) ? res.data : (res.data?.data ?? []);
}

export async function postFeedback(articleId: string, input: CommentInput): Promise<CommentDto> {
  const res = await api.post<CommentDto>(`/articles/${enc(articleId)}/feedback`, input);
  return res.data;
}

/** Own comment, or any comment for editors and admins. Soft delete; 204. */
export async function deleteComment(id: string): Promise<void> {
  await api.delete(`/comments/${enc(id)}`);
}

/** Editors and admins: hide a public comment or restore it. */
export async function moderateComment(
  id: string,
  state: Extract<CommentState, 'HIDDEN' | 'VISIBLE'>,
): Promise<CommentDto> {
  const res = await api.patch<CommentDto>(`/comments/${enc(id)}/moderate`, { state });
  return res.data;
}

/** Recent public comments for moderation, optionally filtered by state. */
export async function listModerationComments(
  query: { state?: CommentState; page?: number; limit?: number } = {},
): Promise<Paginated<ModerationComment>> {
  const params = Object.fromEntries(Object.entries(query).filter(([, v]) => v !== undefined));
  const res = await api.get<Paginated<ModerationComment>>('/moderation/comments', { params });
  return res.data;
}
