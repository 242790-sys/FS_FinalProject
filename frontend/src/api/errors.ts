import { isAxiosError } from 'axios';
import type { ApiErrorBody } from '../types';

export const NETWORK_ERROR_MESSAGE = "Couldn't reach Sonder. Check your connection and try again.";

export const RATE_LIMIT_MESSAGE = 'Too many attempts. Wait a minute and try again.';

function body(err: unknown): ApiErrorBody | undefined {
  if (isAxiosError<ApiErrorBody>(err)) return err.response?.data;
  return undefined;
}

export function getStatus(err: unknown): number | undefined {
  return isAxiosError(err) ? err.response?.status : undefined;
}

export function getErrorCode(err: unknown): string | undefined {
  return body(err)?.error;
}

/** A message written for a person: the server's `message`, or a plain fallback. */
export function getErrorMessage(err: unknown, fallback: string): string {
  if (isAxiosError(err) && !err.response) return NETWORK_ERROR_MESSAGE;
  const status = getStatus(err);
  const message = body(err)?.message;
  const text = Array.isArray(message) ? message[0] : message;
  if (typeof text === 'string' && text.trim()) return text;
  if (status === 429) return RATE_LIMIT_MESSAGE;
  return fallback;
}

/** Maps the error `details` array onto form field names. */
export function getFieldErrors(err: unknown): Record<string, string> {
  const result: Record<string, string> = {};
  for (const detail of body(err)?.details ?? []) {
    if (detail?.field && !result[detail.field]) result[detail.field] = detail.message;
  }
  return result;
}
