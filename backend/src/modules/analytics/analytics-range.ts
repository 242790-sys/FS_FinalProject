/**
 * Date ranges and bucketing for the analytics dashboards (FR-10). Everything is UTC:
 * a "day" is a UTC calendar day and a "week" starts on Monday 00:00 UTC (ISO 8601).
 * SQL buckets with the same rules (`date_trunc` on `ts AT TIME ZONE 'UTC'` +
 * `generate_series`); `fillBuckets` maps its rows onto the keys computed here so empty
 * days/weeks are always present as 0.
 */

export const ANALYTICS_RANGES = ['7d', '30d', '90d'] as const;
export type AnalyticsRange = (typeof ANALYTICS_RANGES)[number];
export const DEFAULT_RANGE: AnalyticsRange = '30d';

export const DAY_MS = 86_400_000;
const WEEK_MS = 7 * DAY_MS;

export const RANGE_DAYS: Record<AnalyticsRange, number> = {
  '7d': 7,
  '30d': 30,
  '90d': 90,
};

export interface ResolvedRange {
  range: AnalyticsRange;
  days: number;
  /** Inclusive start: 00:00 UTC of the first day (today counts as day N). */
  from: Date;
  /** Exclusive end: 00:00 UTC of tomorrow, so today is a whole bucket. */
  to: Date;
  /** The same number of days immediately before `from` (for "+12% vs previous"). */
  previousFrom: Date;
  previousTo: Date;
}

export function startOfUtcDay(d: Date): Date {
  return new Date(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()),
  );
}

/** Monday 00:00 UTC of the ISO week containing `d`. */
export function startOfIsoWeek(d: Date): Date {
  const day = startOfUtcDay(d);
  const sinceMonday = (day.getUTCDay() + 6) % 7; // Sunday (0) → 6
  return new Date(day.getTime() - sinceMonday * DAY_MS);
}

export function resolveRange(
  range: AnalyticsRange,
  now: Date = new Date(),
): ResolvedRange {
  const days = RANGE_DAYS[range];
  const to = new Date(startOfUtcDay(now).getTime() + DAY_MS);
  const from = new Date(to.getTime() - days * DAY_MS);
  return {
    range,
    days,
    from,
    to,
    previousFrom: new Date(from.getTime() - days * DAY_MS),
    previousTo: from,
  };
}

/** `YYYY-MM-DD` of a UTC date (the bucket key format SQL also returns). */
export function dateKey(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** One key per UTC day in [from, to). */
export function dayKeys(from: Date, to: Date): string[] {
  const keys: string[] = [];
  for (let t = startOfUtcDay(from).getTime(); t < to.getTime(); t += DAY_MS) {
    keys.push(dateKey(new Date(t)));
  }
  return keys;
}

/** One key (the Monday) per ISO week that overlaps [from, to). */
export function weekKeys(from: Date, to: Date): string[] {
  const keys: string[] = [];
  if (to.getTime() <= from.getTime()) return keys;
  const last = startOfIsoWeek(new Date(to.getTime() - 1)).getTime();
  for (let t = startOfIsoWeek(from).getTime(); t <= last; t += WEEK_MS) {
    keys.push(dateKey(new Date(t)));
  }
  return keys;
}

/**
 * Lays SQL rows (`{ bucket: 'YYYY-MM-DD', ...counts }`) over the expected keys, in key
 * order. Missing buckets and missing/NULL counts become 0; counts arrive from pg as
 * strings (bigint) and are converted to numbers. Rows outside the keys are ignored.
 */
export function fillBuckets<F extends string>(
  keys: readonly string[],
  rows: readonly Record<string, unknown>[],
  fields: readonly F[],
  bucketField = 'bucket',
): ({ key: string } & Record<F, number>)[] {
  const byKey = new Map<string, Record<string, unknown>>();
  for (const row of rows) {
    const raw = row[bucketField];
    const key =
      raw instanceof Date
        ? dateKey(raw)
        : typeof raw === 'string'
          ? raw.slice(0, 10)
          : '';
    byKey.set(key, row);
  }
  return keys.map((key) => {
    const row = byKey.get(key);
    const out = { key } as { key: string } & Record<F, number>;
    for (const f of fields) {
      (out as Record<string, unknown>)[f] = toCount(row?.[f]);
    }
    return out;
  });
}

/** pg bigint/numeric → number; NULL/undefined/garbage → 0. */
export function toCount(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
}
