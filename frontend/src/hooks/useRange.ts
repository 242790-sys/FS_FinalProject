import { useCallback } from 'react';
import { useSearchParams } from 'react-router';
import { DEFAULT_RANGE, parseRange } from '../lib/analytics';
import type { AnalyticsRange } from '../types';

/** The dashboard range lives in `?range=` (default 30d is left out of the URL). */
export function useRange(): [AnalyticsRange, (range: AnalyticsRange) => void] {
  const [params, setParams] = useSearchParams();
  const range = parseRange(params.get('range'));
  const setRange = useCallback(
    (next: AnalyticsRange) =>
      setParams((prev) => {
        const p = new URLSearchParams(prev);
        if (next === DEFAULT_RANGE) p.delete('range');
        else p.set('range', next);
        return p;
      }),
    [setParams],
  );
  return [range, setRange];
}
