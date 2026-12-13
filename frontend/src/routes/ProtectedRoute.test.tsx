import { screen } from '@testing-library/react';
import { Route, Routes, useLocation } from 'react-router';
import { describe, expect, it } from 'vitest';
import { makeUser, renderWithProviders } from '../test/utils';
import { landingFor, safeNext } from './landing';
import { ProtectedRoute } from './ProtectedRoute';

function LoginProbe() {
  const location = useLocation();
  return <p data-testid="login">{location.pathname + location.search}</p>;
}

function tree() {
  return (
    <Routes>
      <Route path="/login" element={<LoginProbe />} />
      <Route element={<ProtectedRoute roles={['ADMIN']} />}>
        <Route path="/admin/users" element={<p>Users screen</p>} />
      </Route>
    </Routes>
  );
}

describe('ProtectedRoute', () => {
  it('redirects logged-out visitors to /login with a next param', () => {
    renderWithProviders(tree(), { route: '/admin/users?page=2' });
    expect(screen.getByTestId('login')).toHaveTextContent(
      '/login?next=%2Fadmin%2Fusers%3Fpage%3D2',
    );
    expect(screen.queryByText('Users screen')).not.toBeInTheDocument();
  });

  it('shows the 403 page for the wrong role', () => {
    renderWithProviders(tree(), {
      route: '/admin/users',
      auth: { user: makeUser('READER'), status: 'authenticated' },
    });
    expect(
      screen.getByRole('heading', { name: /you don't have access to this page/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /go to home/i })).toHaveAttribute('href', '/');
    expect(screen.queryByText('Users screen')).not.toBeInTheDocument();
  });

  it('renders the page for an allowed role', () => {
    renderWithProviders(tree(), {
      route: '/admin/users',
      auth: { user: makeUser('ADMIN'), status: 'authenticated' },
    });
    expect(screen.getByText('Users screen')).toBeInTheDocument();
  });

  it('renders nothing protected while the session is being restored', () => {
    renderWithProviders(tree(), { route: '/admin/users', auth: { status: 'loading' } });
    expect(screen.queryByText('Users screen')).not.toBeInTheDocument();
    expect(screen.queryByTestId('login')).not.toBeInTheDocument();
  });
});

describe('role landing', () => {
  it('sends each role to its home (FR-01.6)', () => {
    expect(landingFor('READER')).toBe('/');
    expect(landingFor('WRITER')).toBe('/me/stories');
    expect(landingFor('EDITOR')).toBe('/editor/queue');
    expect(landingFor('ADMIN')).toBe('/admin');
  });

  it('honours a safe next path first', () => {
    expect(landingFor('READER', '/settings/profile?tab=1')).toBe('/settings/profile?tab=1');
  });

  it.each(['https://evil.test', '//evil.test/x', '/\\evil.test', 'javascript:alert(1)', '/login'])(
    'rejects unsafe next %s',
    (next) => {
      expect(safeNext(next)).toBeNull();
    },
  );
});
