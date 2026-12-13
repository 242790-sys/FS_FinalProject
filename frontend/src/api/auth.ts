import type { LoginResponse, Role, UserDto } from '../types';
import { api } from './client';

export interface RegisterInput {
  name: string;
  email: string;
  password: string;
  role: Extract<Role, 'READER' | 'WRITER'>;
}

export async function login(email: string, password: string): Promise<LoginResponse> {
  const res = await api.post<LoginResponse>(
    '/auth/login',
    { email, password },
    { skipAuthRefresh: true },
  );
  return res.data;
}

export async function register(input: RegisterInput): Promise<UserDto> {
  const res = await api.post<UserDto>('/auth/register', input, { skipAuthRefresh: true });
  return res.data;
}

export async function logout(): Promise<void> {
  await api.post('/auth/logout', undefined, { skipAuthRefresh: true });
}

export async function me(): Promise<UserDto> {
  const res = await api.get<UserDto>('/auth/me');
  return res.data;
}
