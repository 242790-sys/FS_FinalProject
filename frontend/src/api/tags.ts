import type { PopularTag, TagRef } from '../types';
import { api } from './client';

/** Prefix search for the tag input; the server returns the top 20. */
export async function searchTags(q: string, signal?: AbortSignal): Promise<TagRef[]> {
  const res = await api.get<TagRef[]>('/tags', { params: q ? { q } : {}, signal });
  return res.data;
}

export async function listPopularTags(): Promise<PopularTag[]> {
  const res = await api.get<PopularTag[]>('/tags/popular');
  return res.data;
}

export async function renameTag(id: string, name: string): Promise<TagRef> {
  const res = await api.patch<TagRef>(`/tags/${encodeURIComponent(id)}`, { name });
  return res.data;
}

export async function deleteTag(id: string): Promise<void> {
  await api.delete(`/tags/${encodeURIComponent(id)}`);
}
