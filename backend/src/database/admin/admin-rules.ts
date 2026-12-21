import { checkPasswordPolicy } from '../../common/validation/password-policy';

/** Longer than the sign-up minimum: this account can do everything. */
export const ADMIN_PASSWORD_MIN_LENGTH = 14;

export interface AdminInput {
  name: string;
  email: string;
  password: string;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** Seed and documentation addresses: predictable, so never a real administrator. */
const RESERVED_DOMAINS = /@(sonder\.test|example\.(com|org|net))$/i;
const COMMON = /(password|sonder|admin|qwerty|letmein|123456)/i;

/** Problems with the administrator's details; empty when they can be used. */
export function checkAdminInput(input: Partial<AdminInput>): string[] {
  const problems: string[] = [];
  const name = input.name?.trim() ?? '';
  const email = input.email?.trim() ?? '';
  const password = input.password ?? '';

  if (name.length < 2 || name.length > 80) {
    problems.push('ADMIN_NAME must be 2 to 80 characters.');
  }
  if (!EMAIL.test(email) || email.length > 254) {
    problems.push('ADMIN_EMAIL must be an email address.');
  } else if (RESERVED_DOMAINS.test(email)) {
    problems.push('ADMIN_EMAIL must be a real address, not a demo one.');
  }

  problems.push(...checkPasswordPolicy(password));
  if (password.length < ADMIN_PASSWORD_MIN_LENGTH) {
    problems.push(
      `ADMIN_PASSWORD must be at least ${ADMIN_PASSWORD_MIN_LENGTH} characters.`,
    );
  }
  if (!/[^\p{L}\p{Nd}]/u.test(password)) {
    problems.push('ADMIN_PASSWORD must contain a symbol or space.');
  }
  if (COMMON.test(password)) {
    problems.push(
      'ADMIN_PASSWORD must not contain common words like "password" or "admin".',
    );
  }
  const local = email.split('@')[0]?.toLowerCase();
  if (local && local.length >= 3 && password.toLowerCase().includes(local)) {
    problems.push('ADMIN_PASSWORD must not contain the email name.');
  }
  return problems;
}

/** True for a database on this computer (the demo seed may only run there). */
export function isLocalDatabase(url: string): boolean {
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return false;
  }
  return ['localhost', '127.0.0.1', '[::1]', '::1'].includes(host);
}
