import { BookOpen, Check, PenLine } from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import type { RegisterInput } from '../../api/auth';
import { getErrorCode, getErrorMessage, getFieldErrors, getStatus } from '../../api/errors';
import { AuthLayout } from '../../components/layout/AuthLayout';
import { Button } from '../../components/ui/Button';
import { FormError, Input } from '../../components/ui/Field';
import { useToast } from '../../components/ui/toast-context';
import { useAuth } from '../../context/auth';
import { PASSWORD_HINT, emailProblem, passwordProblem } from '../../lib/validation';

type Field = 'name' | 'email' | 'password';
type Errors = Partial<Record<Field, string>>;

const ROLE_OPTIONS = [
  {
    value: 'READER' as const,
    title: 'Read',
    desc: 'Read stories, like them and join the conversation.',
    Icon: BookOpen,
  },
  {
    value: 'WRITER' as const,
    title: 'Write',
    desc: 'Write stories and submit them for editorial review.',
    Icon: PenLine,
  },
];

export function RegisterPage() {
  const { register } = useAuth();
  const toast = useToast();
  const [params] = useSearchParams();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<RegisterInput['role']>('READER');
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  function focusFirst(errs: Errors) {
    const first = (['name', 'email', 'password'] as Field[]).find((f) => errs[f]);
    const target = { name: nameRef, email: emailRef, password: passwordRef }[first ?? 'name'];
    if (first) target.current?.focus();
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const nextErrors: Errors = {
      name: name.trim() ? undefined : 'Enter your name.',
      email: emailProblem(email) ?? undefined,
      password: passwordProblem(password) ?? undefined,
    };
    setErrors(nextErrors);
    setFormError(null);
    if (Object.values(nextErrors).some(Boolean)) return focusFirst(nextErrors);

    setBusy(true);
    try {
      await register({ name: name.trim(), email: email.trim(), password, role });
      toast('Account created. Welcome to Sonder.');
    } catch (err) {
      const fields = getFieldErrors(err) as Errors;
      if (getStatus(err) === 409 || getErrorCode(err) === 'EMAIL_TAKEN') {
        fields.email = fields.email ?? 'An account with this email already exists. Log in instead.';
      }
      if (Object.keys(fields).length) {
        setErrors(fields);
        focusFirst(fields);
      } else {
        setFormError(getErrorMessage(err, "Couldn't create your account. Try again in a moment."));
      }
      setBusy(false);
    }
  }

  const next = params.get('next');
  const loginHref = next ? `/login?next=${encodeURIComponent(next)}` : '/login';

  return (
    <AuthLayout
      title="Create your account"
      intro="Join Sonder to read, write and discover stories."
      footer={
        <p>
          Already have an account? <Link to={loginHref}>Log in</Link>
        </p>
      }
    >
      <title>Create account · Sonder</title>
      <form className="auth-form" onSubmit={onSubmit} noValidate>
        {formError && <FormError>{formError}</FormError>}
        <Input
          ref={nameRef}
          label="Name"
          name="name"
          autoComplete="name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          error={errors.name}
          maxLength={80}
          required
        />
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
          autoComplete="new-password"
          hint={PASSWORD_HINT}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={errors.password}
          required
        />
        <fieldset className="role-choice">
          <legend>I want to</legend>
          <div className="role-options">
            {ROLE_OPTIONS.map(({ value, title, desc, Icon }) => (
              <label key={value} className="role-option">
                <input
                  type="radio"
                  name="role"
                  value={value}
                  checked={role === value}
                  onChange={() => setRole(value)}
                />
                <span className="role-option-title">
                  <Icon size={18} aria-hidden="true" />
                  {title}
                  <Check size={16} aria-hidden="true" className="role-check" />
                </span>
                <span className="role-option-desc">{desc}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <Button type="submit" variant="primary" busy={busy}>
          {busy ? 'Creating account…' : 'Create account'}
        </Button>
      </form>
    </AuthLayout>
  );
}
