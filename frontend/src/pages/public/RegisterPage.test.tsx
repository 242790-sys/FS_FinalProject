import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AxiosError } from 'axios';
import { describe, expect, it, vi } from 'vitest';
import { makeUser, renderWithProviders } from '../../test/utils';
import { RegisterPage } from './RegisterPage';
import { expectNoAxeViolations } from '../../test/axe';

async function fillBasics() {
  await userEvent.type(screen.getByLabelText('Name'), 'Ada Writer');
  await userEvent.type(screen.getByLabelText('Email'), 'ada@sonder.test');
  await userEvent.type(screen.getByLabelText('Password'), 'password1');
}

describe('RegisterPage', () => {
  it('defaults to Read and lets the visitor choose Write', async () => {
    const register = vi.fn().mockResolvedValue(makeUser('WRITER'));
    renderWithProviders(<RegisterPage />, { auth: { register } });

    const group = screen.getByRole('group', { name: 'I want to' });
    expect(group).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /^read/i })).toBeChecked();

    await fillBasics();
    await userEvent.click(screen.getByRole('radio', { name: /^write/i }));
    expect(screen.getByRole('radio', { name: /^write/i })).toBeChecked();
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }));

    expect(register).toHaveBeenCalledWith({
      name: 'Ada Writer',
      email: 'ada@sonder.test',
      password: 'password1',
      role: 'WRITER',
    });
    await expectNoAxeViolations(document.body);
  });

  it('sends READER when Read is kept', async () => {
    const register = vi.fn().mockResolvedValue(makeUser('READER'));
    renderWithProviders(<RegisterPage />, { auth: { register } });
    await fillBasics();
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
    expect(register).toHaveBeenCalledWith(expect.objectContaining({ role: 'READER' }));
  });

  it('applies the password policy on the client', async () => {
    const register = vi.fn();
    renderWithProviders(<RegisterPage />, { auth: { register } });
    await userEvent.type(screen.getByLabelText('Name'), 'Ada');
    await userEvent.type(screen.getByLabelText('Email'), 'ada@sonder.test');
    await userEvent.type(screen.getByLabelText('Password'), 'onlyletters');
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
    expect(screen.getByLabelText('Password')).toHaveAccessibleDescription(
      /include at least one letter and one number/i,
    );
    expect(register).not.toHaveBeenCalled();
  });

  it('maps 409 EMAIL_TAKEN onto the email field', async () => {
    const register = vi.fn().mockRejectedValue(
      new AxiosError('Conflict', 'ERR_BAD_REQUEST', undefined, null, {
        status: 409,
        statusText: '',
        headers: {},
        config: {} as never,
        data: { statusCode: 409, error: 'EMAIL_TAKEN', message: 'Email already registered.' },
      }),
    );
    renderWithProviders(<RegisterPage />, { auth: { register } });
    await fillBasics();
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByText(/already exists/i)).toBeInTheDocument();
    expect(screen.getByLabelText('Email')).toHaveAttribute('aria-invalid', 'true');
  });
});
