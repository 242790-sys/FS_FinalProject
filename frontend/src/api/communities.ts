import type {
  CommentDto,
  CommentInput,
  CommunityDetail,
  CommunityInput,
  CommunityMember,
  CommunityPostDetail,
  CommunityPostInput,
  CommunityPostSort,
  CommunityPostSummary,
  CommunitySummary,
  Paginated,
} from '../types';
import { api } from './client';

const path = (id: string, rest = '') => `/communities/${encodeURIComponent(id)}${rest}`;

export async function listCommunities(query: {
  q?: string;
  /** Category slug. */
  topic?: string;
  joined?: boolean;
  page?: number;
  limit?: number;
}): Promise<Paginated<CommunitySummary>> {
  const res = await api.get<Paginated<CommunitySummary>>('/communities', {
    params: {
      ...query,
      q: query.q || undefined,
      topic: query.topic || undefined,
      joined: query.joined || undefined,
    },
  });
  return res.data;
}

export async function getCommunity(slug: string): Promise<CommunityDetail> {
  const res = await api.get<CommunityDetail>(path(slug));
  return res.data;
}

/** Site admins only. The creator starts as the community administrator. */
export async function createCommunity(input: CommunityInput): Promise<CommunityDetail> {
  const res = await api.post<CommunityDetail>('/communities', input);
  return res.data;
}

/** Community administrator; `archived` needs a site admin. */
export async function updateCommunity(
  id: string,
  input: Partial<CommunityInput> & { archived?: boolean },
): Promise<CommunityDetail> {
  const res = await api.patch<CommunityDetail>(path(id), input);
  return res.data;
}

/** Makes another member the community administrator. */
export async function transferCommunity(id: string, userId: string): Promise<CommunityDetail> {
  const res = await api.post<CommunityDetail>(path(id, '/transfer'), { userId });
  return res.data;
}

export async function joinCommunity(id: string): Promise<CommunityDetail> {
  const res = await api.post<CommunityDetail>(path(id, '/join'));
  return res.data;
}

export async function leaveCommunity(id: string): Promise<void> {
  await api.delete(path(id, '/members/me'));
}

export async function listCommunityMembers(
  id: string,
  query: { q?: string; page?: number; limit?: number },
): Promise<Paginated<CommunityMember>> {
  const res = await api.get<Paginated<CommunityMember>>(path(id, '/members'), {
    params: { ...query, q: query.q || undefined },
  });
  return res.data;
}

export async function changeCommunityRole(
  id: string,
  userId: string,
  role: 'MODERATOR' | 'MEMBER',
): Promise<CommunityMember> {
  const res = await api.patch<CommunityMember>(path(id, `/members/${encodeURIComponent(userId)}`), {
    role,
  });
  return res.data;
}

// ── Posts ───────────────────────────────────────────────────────────────────

const postPath = (id: string, rest = '') => `/community-posts/${encodeURIComponent(id)}${rest}`;
const commentPath = (id: string, rest = '') =>
  `/community-comments/${encodeURIComponent(id)}${rest}`;

/** Posts from every community the caller may read, or one of them. */
export async function searchPosts(query: {
  communityId?: string;
  q?: string;
  sort?: CommunityPostSort;
  page?: number;
  limit?: number;
}): Promise<Paginated<CommunityPostSummary>> {
  const res = await api.get<Paginated<CommunityPostSummary>>('/community-posts', {
    params: { ...query, communityId: query.communityId || undefined, q: query.q || undefined },
  });
  return res.data;
}

/** The feed on the community's own page: moderators also get the hidden posts. */
export async function listCommunityPosts(
  communityId: string,
  query: { q?: string; sort?: CommunityPostSort; page?: number; limit?: number },
): Promise<Paginated<CommunityPostSummary>> {
  const res = await api.get<Paginated<CommunityPostSummary>>(path(communityId, '/posts'), {
    params: { ...query, q: query.q || undefined },
  });
  return res.data;
}

export async function getPost(id: string): Promise<CommunityPostDetail> {
  const res = await api.get<CommunityPostDetail>(postPath(id));
  return res.data;
}

/** The same text sent twice within a few minutes answers with the first post. */
export async function createPost(
  communityId: string,
  input: CommunityPostInput,
): Promise<CommunityPostDetail> {
  const res = await api.post<CommunityPostDetail>(path(communityId, '/posts'), input);
  return res.data;
}

export async function updatePost(
  id: string,
  input: CommunityPostInput,
): Promise<CommunityPostDetail> {
  const res = await api.patch<CommunityPostDetail>(postPath(id), input);
  return res.data;
}

export async function deletePost(id: string): Promise<void> {
  await api.delete(postPath(id));
}

export async function moderatePost(
  id: string,
  state: 'HIDDEN' | 'VISIBLE',
): Promise<CommunityPostDetail> {
  const res = await api.patch<CommunityPostDetail>(postPath(id, '/moderate'), { state });
  return res.data;
}

// ── Comments on posts ───────────────────────────────────────────────────────

export async function listPostComments(
  postId: string,
  query: { page?: number; limit?: number } = {},
): Promise<Paginated<CommentDto>> {
  const res = await api.get<Paginated<CommentDto>>(postPath(postId, '/comments'), {
    params: query,
  });
  return res.data;
}

export async function commentOnPost(postId: string, input: CommentInput): Promise<CommentDto> {
  const res = await api.post<CommentDto>(postPath(postId, '/comments'), input);
  return res.data;
}

export async function updatePostComment(id: string, body: string): Promise<CommentDto> {
  const res = await api.patch<CommentDto>(commentPath(id), { body });
  return res.data;
}

export async function deletePostComment(id: string): Promise<void> {
  await api.delete(commentPath(id));
}

export async function moderatePostComment(
  id: string,
  state: 'HIDDEN' | 'VISIBLE',
): Promise<CommentDto> {
  const res = await api.patch<CommentDto>(commentPath(id, '/moderate'), { state });
  return res.data;
}
