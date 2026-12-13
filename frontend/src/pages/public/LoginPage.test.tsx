import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AxiosError } from 'axios';
import { describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '../../test/utils';
import { LoginPage } from './LoginPage';
import { expectNoAxeViolations } from '../../test/axe';

function httpError(status: number, message: string) {
  return new AxiosError('Request failed', 'ERR_BAD_REQUEST', undefined, null, {
    status,
    statusText: '',
    headers: {},
    config: {} as never,
    data: { statusCode: status, error: 'X', message, path: '/api/v1/auth/login', timestamp: '' },
  });
}

describe('LoginPage', () => {
  it('validates fields on the client before calling the API', async () => {
    const login = vi.fn();
    renderWithProviders(<LoginPage />, { auth: { login } });
    await userEvent.click(screen.getByRole('button', { name: 'Log in' }));

    const email = screen.getByLabelText('Email');
    expect(email).toHaveAttribute('aria-invalid', 'true');
    expect(email).toHaveAccessibleDescription('Enter your email address.');
    expect(screen.getByLabelText('Password')).toHaveAccessibleDescription('Enter your password.');
    expect(email).toHaveFocus();
    expect(login).not.toHaveBeenCalled();

    await userEvent.type(email, 'not-an-email');
    await userEvent.click(screen.getByRole('button', { name: 'Log in' }));
    expect(email).toHaveAccessibleDescription('Enter an email address like name@example.com.');
    expect(login).not.toHaveBeenCalled();
    await expectNoAxeViolations(document.body);
  });

  it('shows the server message when the credentials are rejected', async () => {
    const login = vi.fn().mockRejectedValue(httpError(401, 'Email or password is incorrect.'));
    renderWithProviders(<LoginPage />, { auth: { login } });
    await userEvent.type(screen.getByLabelText('Email'), 'reader@sonder.test');
    await userEvent.type(screen.getByLabelText('Password'), 'wrongpass1');
    await userEvent.click(screen.getByRole('button', { name: 'Log in' }));

    expect(login).toHaveBeenCalledWith('reader@sonder.test', 'wrongpass1');
    expect(await screen.findByRole('alert')).toHaveTextContent('Email or password is incorrect.');
    expect(screen.getByRole('button', { name: 'Log in' })).toBeEnabled();
  });

  it('shows the deactivated-account message on 403', async () => {
    const login = vi.fn().mockRejectedValue(httpError(403, 'This account has been deactivated.'));
    renderWithProviders(<LoginPage />, { auth: { login } });
    await userEvent.type(screen.getByLabelText('Email'), 'gone@sonder.test');
    await userEvent.type(screen.getByLabelText('Password'), 'password1');
    await userEvent.click(screen.getByRole('button', { name: 'Log in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This account has been deactivated.',
    );
  });

  it('shows a plain message when the network is down', async () => {
    const login = vi.fn().mockRejectedValue(new AxiosError('Network Error', 'ERR_NETWORK'));
    renderWithProviders(<LoginPage />, { auth: { login } });
    await userEvent.type(screen.getByLabelText('Email'), 'a@sonder.test');
    await userEvent.type(screen.getByLabelText('Password'), 'password1');
    await userEvent.click(screen.getByRole('button', { name: 'Log in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      "Couldn't reach Sonder. Check your connection and try again.",
    );
  });
});
