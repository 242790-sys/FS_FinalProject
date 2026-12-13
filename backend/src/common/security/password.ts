import * as bcrypt from 'bcrypt';

/** bcrypt cost factor (docs/08 §1). */
export const BCRYPT_ROUNDS = 12;

export function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, BCRYPT_ROUNDS);
}

export function verifyPassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}

/**
 * A valid bcrypt hash of a random string. Compared against when the email is unknown,
 * so "no such user" and "wrong password" take about the same time.
 */
export const TIMING_DUMMY_HASH =
  '$2b$12$gX0RXNqahvR0L8koiA633uR0q6mzj87n.QhS4K.84QZIcywmKIIG.';
