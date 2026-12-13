import type { ReactNode } from 'react';
import { Navigate, Outlet, useLocation, useSearchParams } from 'react-router';
import { PageLoader } from '../components/ui/Spinner';
import { useAuth } from '../context/auth';
import { ForbiddenPage } from '../pages/public/ForbiddenPage';
import type { Role } from '../types';
import { landingFor, loginPath } from './landing';

/**
 * Client-side gate for screens. The server still enforces every permission;
 * this only decides what to render.
 */
export function ProtectedRoute({ roles, children }: { roles?: Role[]; children?: ReactNode }) {
  const { status, user } = useAuth();
  const location = useLocation();

  if (status === 'loading') return <PageLoader />;
  if (!user) return <Navigate to={loginPath(location.pathname + location.search)} replace />;
  if (roles && !roles.includes(user.role)) return <ForbiddenPage />;
  return children ?? <Outlet />;
}

/**
 * Login/Register. Once a user is signed in (already, or just now) they go to a safe
 * `?next=` path or their role landing page (docs/01 FR-01.6).
 */
export function GuestOnlyRoute({ children }: { children: ReactNode }) {
  const { status, user } = useAuth();
  const [params] = useSearchParams();
  if (status === 'loading') return <PageLoader />;
  if (user) return <Navigate to={landingFor(user.role, params.get('next'))} replace />;
  return children;
}
