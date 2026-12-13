import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router';
import * as authApi from '../api/auth';
import { refreshSession, setSessionHandlers } from '../api/client';
import { setAccessToken } from '../api/tokenStore';
import { loginPath } from '../routes/landing';
import type { UserDto } from '../types';
import { AuthContext, type AuthStatus, type AuthValue } from './auth';

const AUTH_PAGES = ['/login', '/register'];

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserDto | null>(null);
  const [status, setStatus] = useState<AuthStatus>('loading');
  const navigate = useNavigate();
  const location = useLocation();
  const locationRef = useRef(location);
  useEffect(() => {
    locationRef.current = location;
  });

  // Registered before the bootstrap effect below so a refresh can report back.
  useEffect(() => {
    setSessionHandlers({
      onRefreshed: (next) => {
        setUser(next);
        setStatus('authenticated');
      },
      onSessionExpired: () => {
        setUser(null);
        setStatus('anonymous');
        const { pathname, search } = locationRef.current;
        if (AUTH_PAGES.includes(pathname)) return;
        navigate(`${loginPath(pathname + search)}&reason=expired`, { replace: true });
      },
    });
    return () => setSessionHandlers({});
  }, [navigate]);

  // Restore the session from the refresh cookie on first load.
  useEffect(() => {
    refreshSession().catch(() => {
      setAccessToken(null);
      setUser(null);
      setStatus('anonymous');
    });
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const res = await authApi.login(email, password);
    setAccessToken(res.accessToken);
    setUser(res.user);
    setStatus('authenticated');
    return res.user;
  }, []);

  const register = useCallback(
    async (input: authApi.RegisterInput) => {
      await authApi.register(input);
      return login(input.email, input.password);
    },
    [login],
  );

  const logout = useCallback(async () => {
    try {
      await authApi.logout();
    } catch {
      /* the local session is cleared either way */
    }
    setAccessToken(null);
    setUser(null);
    setStatus('anonymous');
  }, []);

  const updateUser = useCallback((next: UserDto) => setUser(next), []);

  const value = useMemo<AuthValue>(
    () => ({ user, status, login, register, logout, updateUser }),
    [user, status, login, register, logout, updateUser],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
