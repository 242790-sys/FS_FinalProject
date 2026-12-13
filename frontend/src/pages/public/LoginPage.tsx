import { useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { getErrorMessage, getFieldErrors, getStatus } from '../../api/errors';
import { AuthLayout } from '../../components/layout/AuthLayout';
import { Button } from '../../components/ui/Button';
import { FormError, Input } from '../../components/ui/Field';
import { useAuth } from '../../context/auth';
import { emailProblem } from '../../lib/validation';

interface Errors {
  email?: string;
  password?: string;
}

export function LoginPage() {
  const { login } = useAuth();
  const [params] = useSearchParams();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const expired = params.get('reason') === 'expired';
  const next = params.get('next');

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const nextErrors: Errors = {
      email: emailProblem(email) ?? undefined,
      password: password ? undefined : 'Enter your password.',
    };
    setErrors(nextErrors);
    setFormError(null);
    if (nextErrors.email) return emailRef.current?.focus();
    if (nextErrors.password) return passwordRef.current?.focus();

    setBusy(true);
    try {
      // GuestOnlyRoute redirects to `next` or the role landing page once signed in.
      await login(email.trim(), password);
    } catch (err) {
      const status = getStatus(err);
      const fields = getFieldErrors(err);
      if (Object.keys(fields).length) setErrors(fields);
      const fallback =
        status === 401
          ? 'Email or password is incorrect.'
          : status === 403
            ? 'This account has been deactivated. Contact an admin to restore access.'
            : "Couldn't log you in. Try again in a moment.";
      setFormError(getErrorMessage(err, fallback));
      setBusy(false);
    }
  }

  const registerHref = next ? `/register?next=${encodeURIComponent(next)}` : '/register';

  return (
    <AuthLayout
      title="Log in to Sonder"
      footer={
        <p>
          New to Sonder? <Link to={registerHref}>Create an account</Link>
        </p>
      }
    >
      <title>Log in · Sonder</title>
      <form className="auth-form" onSubmit={onSubmit} noValidate>
        {expired && !formError && (
          <p className="muted" role="status">
            Your session expired. Log in again to keep going.
          </p>
        )}
        {formError && <FormError>{formError}</FormError>}
        <Input
          ref={emailRef}
          label="Email"
          type="email"
          name="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          error={errors.email}
          required
        />
        <Input
          ref={passwordRef}
          label="Password"
          type="password"
          name="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={errors.password}
          required
        />
        <Button type="submit" variant="primary" busy={busy}>
          {busy ? 'Logging in…' : 'Log in'}
        </Button>
      </form>
    </AuthLayout>
  );
}
