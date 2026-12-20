import { useCallback, useEffect, useEffectEvent, useState } from 'react';
import { getErrorMessage, getStatus } from '../../api/errors';
import type { Paginated } from '../../types';

interface Result<T> {
  key: string;
  data?: T;
  error?: { message: string; status?: number };
}

/**
 * Loads something whenever `key` changes; `null` waits. While a new key loads, `data` still
 * holds the previous answer (so lists don't flash) and `loading` is true.
 */
export function useLoad<T>(key: string | null, load: () => Promise<T>, failed: string) {
  const [attempt, setAttempt] = useState(0);
  const requestKey = `${key}#${attempt}`;
  const [result, setResult] = useState<Result<T> | null>(null);
  const run = useEffectEvent(load);

  useEffect(() => {
    if (key === null) return;
    let cancelled = false;
    run()
      .then((data) => !cancelled && setResult({ key: requestKey, data }))
      .catch((err) => {
        if (cancelled) return;
        const error = { message: getErrorMessage(err, failed), status: getStatus(err) };
        setResult({ key: requestKey, error });
      });
    return () => {
      cancelled = true;
    };
  }, [key, requestKey, failed]);

  const loading = result?.key !== requestKey;
  return {
    data: result?.data,
    error: loading ? undefined : result?.error,
    loading,
    reload: useCallback(() => setAttempt((n) => n + 1), []),
    /** Puts a newer answer in place, e.g. what a save returned. */
    setData: useCallback((data: T) => setResult((r) => r && { key: r.key, data }), []),
  };
}

/** Asks for the last page instead when `page` no longer exists, e.g. after someone left. */
export async function existingPage<T>(
  page: number,
  fetch: (page: number) => Promise<Paginated<T>>,
): Promise<Paginated<T>> {
  const list = await fetch(page);
  const { totalPages } = list.meta;
  return list.data.length === 0 && totalPages > 0 && page > totalPages ? fetch(totalPages) : list;
}
