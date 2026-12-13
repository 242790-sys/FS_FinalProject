import { config } from 'dotenv';
import { join } from 'path';

/** Loads backend/.env for scripts that run outside Nest (CLI, seeds, tests). */
export function loadEnv(): void {
  config({ path: join(__dirname, '..', '..', '.env'), quiet: true });
}

export function requireEnv(key: string): string {
  const value = process.env[key];
  if (!value) {
    throw new Error(`Missing required environment variable ${key}.`);
  }
  return value;
}
