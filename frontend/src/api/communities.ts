import type {
  CommunityDetail,
  CommunityInput,
  CommunityMember,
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
