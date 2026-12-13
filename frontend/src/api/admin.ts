import type { ActivityLog, Paginated, Role, UserDto } from '../types';
import { api } from './client';

export interface UserListQuery {
  search?: string;
  role?: Role | '';
  isActive?: 'true' | 'false' | '';
  page: number;
  limit: number;
}

/** Drops empty values so the query string stays clean. */
function clean<T extends object>(params: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(params).filter(([, v]) => v !== '' && v !== undefined && v !== null),
  ) as Partial<T>;
}

export async function listUsers(query: UserListQuery): Promise<Paginated<UserDto>> {
  const res = await api.get<Paginated<UserDto>>('/admin/users', { params: clean(query) });
  return res.data;
}

export async function changeUserRole(id: string, role: Role): Promise<UserDto> {
  const res = await api.patch<UserDto>(`/admin/users/${encodeURIComponent(id)}/role`, { role });
  return res.data;
}

export async function changeUserStatus(id: string, isActive: boolean): Promise<UserDto> {
  const res = await api.patch<UserDto>(`/admin/users/${encodeURIComponent(id)}/status`, {
    isActive,
  });
  return res.data;
}

export interface ActivityQuery {
  actor?: string;
  /** Comma-separated action codes. */
  action?: string;
  entityType?: string;
  entityId?: string;
  from?: string;
  to?: string;
  page: number;
  limit: number;
}

export async function listActivityLogs(
  query: ActivityQuery,
  signal?: AbortSignal,
): Promise<Paginated<ActivityLog>> {
  const res = await api.get<Paginated<ActivityLog>>('/admin/activity-logs', {
    params: clean(query),
    signal,
  });
  return res.data;
}

/** Distinct action codes recorded so far (`GET /admin/activity-logs/actions`). */
export async function listActivityActions(signal?: AbortSignal): Promise<string[]> {
  const res = await api.get<string[] | { data: string[] }>('/admin/activity-logs/actions', {
    signal,
  });
  return Array.isArray(res.data) ? res.data : (res.data?.data ?? []);
}
