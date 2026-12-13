import { useCallback, useEffect, useState } from 'react';
import { getErrorMessage } from '../api/errors';
import type { AnalyticsRange } from '../types';

export type RangeDataState<T> =
  { kind: 'loading' } | { kind: 'ready'; data: T } | { kind: 'error'; message: string };

/**
 * Loads a dashboard for a range; a new range (or a retry) aborts the previous request and
 * shows the loading state again. `load` must be stable (a module-level API function).
 */
export function useRangeData<T>(
  load: (range: AnalyticsRange, signal: AbortSignal) => Promise<T>,
  range: AnalyticsRange,
  errorMessage: string,
): { state: RangeDataState<T>; retry: () => void } {
  const [attempt, setAttempt] = useState(0);
  const key = `${range}|${attempt}`;
  const [state, setState] = useState<{ key: string; value: RangeDataState<T> }>({
    key,
    value: { kind: 'loading' },
  });
  if (state.key !== key) setState({ key, value: { kind: 'loading' } });

  useEffect(() => {
    const controller = new AbortController();
    load(range, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setState({ key, value: { kind: 'ready', data } });
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setState({ key, value: { kind: 'error', message: getErrorMessage(err, errorMessage) } });
      });
    return () => controller.abort();
  }, [load, range, key, errorMessage]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { state: state.key === key ? state.value : { kind: 'loading' }, retry };
}
