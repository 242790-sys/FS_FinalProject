import type { UserDto, UserProfile } from '../types';
import { api } from './client';

export async function updateProfile(input: { name: string; bio: string | null }): Promise<UserDto> {
  const res = await api.patch<UserDto>('/users/me', input);
  return res.data;
}

export async function changePassword(input: {
  currentPassword: string;
  newPassword: string;
}): Promise<void> {
  await api.patch('/users/me/password', input);
}

/** Public profile for `/author/:id`. 404 when the user doesn't exist. */
export async function getUserProfile(id: string, signal?: AbortSignal): Promise<UserProfile> {
  const res = await api.get<UserProfile>(`/users/${encodeURIComponent(id)}/profile`, { signal });
  return res.data;
}
