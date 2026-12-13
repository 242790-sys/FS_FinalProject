import { act, render, screen, waitFor } from '@testing-library/react';
import { AxiosError, type AxiosAdapter, type InternalAxiosRequestConfig } from 'axios';
import { afterEach, describe, expect, it } from 'vitest';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { api } from '../api/client';
import { getAccessToken, setAccessToken } from '../api/tokenStore';
import { makeUser } from '../test/utils';
import { useAuth } from './auth';
import { AuthProvider } from './AuthProvider';

const writer = makeUser('WRITER');
const originalAdapter = api.defaults.adapter;

function respond(config: InternalAxiosRequestConfig, status: number, data: unknown) {
  const response = { data, status, statusText: '', headers: {}, config };
  return status >= 400
    ? Promise.reject(new AxiosError('fail', 'ERR_BAD_REQUEST', config, null, response))
    : Promise.resolve(response);
}

function Probe() {
  const { status, user } = useAuth();
  const location = useLocation();
  return (
    <>
      <p data-testid="status">{status}</p>
      <p data-testid="user">{user?.email ?? 'none'}</p>
      <p data-testid="path">{location.pathname + location.search}</p>
    </>
  );
}

function renderProvider(adapter: AxiosAdapter, route = '/me/stories') {
  api.defaults.adapter = adapter;
  return render(
    <MemoryRouter initialEntries={[route]}>
      <AuthProvider>
        <Routes>
          <Route path="*" element={<Probe />} />
        </Routes>
      </AuthProvider>
    </MemoryRouter>,
  );
}

afterEach(() => {
  api.defaults.adapter = originalAdapter;
  setAccessToken(null);
});

describe('AuthProvider', () => {
  it('restores the session from the refresh cookie on load', async () => {
    renderProvider((config) =>
      config.url === '/auth/refresh'
        ? respond(config, 200, { accessToken: 'tok', user: writer })
        : respond(config, 404, {}),
    );
    expect(screen.getByTestId('status')).toHaveTextContent('loading');
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('authenticated'));
    expect(screen.getByTestId('user')).toHaveTextContent(writer.email);
    expect(getAccessToken()).toBe('tok');
  });

  it('becomes anonymous when there is no refresh cookie', async () => {
    renderProvider((config) => respond(config, 401, { statusCode: 401, message: 'No session' }));
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('anonymous'));
    expect(screen.getByTestId('user')).toHaveTextContent('none');
    // The bootstrap refresh must not bounce visitors to /login.
    expect(screen.getByTestId('path')).toHaveTextContent('/me/stories');
  });

  it('clears the user and sends them to /login?next= when a refresh fails mid-session', async () => {
    let refreshes = 0;
    renderProvider((config) => {
      if (config.url === '/auth/refresh') {
        refreshes += 1;
        return refreshes === 1
          ? respond(config, 200, { accessToken: 'tok', user: writer })
          : respond(config, 401, {});
      }
      return respond(config, 401, {});
    });
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('authenticated'));

    await act(async () => {
      await api.get('/me/articles').catch(() => undefined);
    });

    expect(screen.getByTestId('status')).toHaveTextContent('anonymous');
    expect(screen.getByTestId('path')).toHaveTextContent(
      '/login?next=%2Fme%2Fstories&reason=expired',
    );
  });
});
