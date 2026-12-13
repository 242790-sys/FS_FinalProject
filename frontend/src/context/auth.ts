import { createContext, useContext } from 'react';
import type { RegisterInput } from '../api/auth';
import type { UserDto } from '../types';

export type AuthStatus = 'loading' | 'authenticated' | 'anonymous';

export interface AuthValue {
  user: UserDto | null;
  status: AuthStatus;
  login: (email: string, password: string) => Promise<UserDto>;
  register: (input: RegisterInput) => Promise<UserDto>;
  logout: () => Promise<void>;
  /** Replace the cached user after a profile update. */
  updateUser: (user: UserDto) => void;
}

export const AuthContext = createContext<AuthValue | null>(null);

export function useAuth(): AuthValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside <AuthProvider>');
  return value;
}
