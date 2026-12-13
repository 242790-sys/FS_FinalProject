const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function emailProblem(email: string): string | null {
  if (!email.trim()) return 'Enter your email address.';
  if (!EMAIL_RE.test(email.trim())) return 'Enter an email address like name@example.com.';
  return null;
}

export const PASSWORD_HINT = 'At least 8 characters, with at least one letter and one number.';

/** Mirrors the server policy (docs/08 §1); the server stays the authority. */
export function passwordProblem(password: string): string | null {
  if (!password) return 'Enter a password.';
  if (password.length < 8) return 'Use at least 8 characters.';
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password))
    return 'Include at least one letter and one number.';
  if (new TextEncoder().encode(password).length > 72) return 'Use 72 characters or fewer.';
  return null;
}
