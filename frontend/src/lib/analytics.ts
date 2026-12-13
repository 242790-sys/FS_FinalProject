import type { AnalyticsRange } from '../types';
import { humanize } from './format';

// ── Range ────────────────────────────────────────────────────────────────────

export const RANGES: readonly AnalyticsRange[] = ['7d', '30d', '90d'];
export const DEFAULT_RANGE: AnalyticsRange = '30d';

export const RANGE_DAYS: Record<AnalyticsRange, number> = { '7d': 7, '30d': 30, '90d': 90 };

/** `?range=` value → a known range (anything else falls back to 30 days). */
export function parseRange(value: string | null | undefined): AnalyticsRange {
  return (RANGES as readonly string[]).includes(value ?? '')
    ? (value as AnalyticsRange)
    : DEFAULT_RANGE;
}

/** "the last 30 days" */
export function rangeText(range: AnalyticsRange): string {
  return `the last ${RANGE_DAYS[range]} days`;
}

// ── Numbers ──────────────────────────────────────────────────────────────────

const numberFmt = new Intl.NumberFormat('en');

export function formatNumber(n: number): string {
  return numberFmt.format(n);
}

/**
 * Change against the previous period, in words (never colour alone):
 * "Up 12% vs previous 30 days", "Down 8% vs …", "No change vs …",
 * "Up from 0 in the previous 30 days", or "No earlier data to compare" without a previous value.
 */
export function changeText(
  current: number,
  previous: number | null | undefined,
  range: AnalyticsRange,
): string {
  const period = `previous ${RANGE_DAYS[range]} days`;
  if (previous === null || previous === undefined) return 'No earlier data to compare';
  if (current === previous) return `No change vs ${period}`;
  if (previous === 0) return `Up from 0 in the ${period}`;
  const pct = ((current - previous) / previous) * 100;
  const direction = pct > 0 ? 'Up' : 'Down';
  const rounded = Math.round(Math.abs(pct));
  const amount = rounded === 0 ? 'less than 1%' : `${formatNumber(rounded)}%`;
  return `${direction} ${amount} vs ${period}`;
}

/** Direction of a change, for the arrow icon next to the words. */
export function changeDirection(
  current: number,
  previous: number | null | undefined,
): 'up' | 'down' | 'flat' | null {
  if (previous === null || previous === undefined) return null;
  if (current === previous) return 'flat';
  return current > previous ? 'up' : 'down';
}

/** Average time in review: "Under an hour", "6 hours", "1 day", "1.5 days", or "—" with no data. */
export function humanizeHours(hours: number | null | undefined): string {
  if (hours === null || hours === undefined || !Number.isFinite(hours) || hours < 0) return '—';
  if (hours < 1) return 'Under an hour';
  if (hours < 24) {
    const h = Math.round(hours);
    return `${h} ${h === 1 ? 'hour' : 'hours'}`;
  }
  const days = Math.round((hours / 24) * 10) / 10;
  return `${days.toLocaleString('en')} ${days === 1 ? 'day' : 'days'}`;
}

// ── Dates ────────────────────────────────────────────────────────────────────

const dayFmt = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const longDayFmt = new Intl.DateTimeFormat('en', {
  month: 'long',
  day: 'numeric',
  year: 'numeric',
  timeZone: 'UTC',
});

function parseDay(day: string): Date | null {
  const d = new Date(`${day.slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** `2026-03-04` → "Mar 4" (axis ticks). The date is a calendar day, so it is read in UTC. */
export function shortDay(day: string): string {
  const d = parseDay(day);
  return d ? dayFmt.format(d) : day;
}

/** `2026-03-04` → "March 4, 2026" (tooltips and tables). */
export function longDay(day: string): string {
  const d = parseDay(day);
  return d ? longDayFmt.format(d) : day;
}

/** Week starting `2026-03-02` → "Week of Mar 2". */
export function weekLabel(week: string): string {
  return `Week of ${shortDay(week)}`;
}

// ── Sorting ──────────────────────────────────────────────────────────────────

export type SortDirection = 'ascending' | 'descending';

export interface SortState<K extends string> {
  key: K;
  direction: SortDirection;
}

/** Sorts rows by a numeric column; ties keep the original order. */
export function sortRows<T, K extends string & keyof T>(
  rows: readonly T[],
  sort: SortState<K>,
): T[] {
  const factor = sort.direction === 'ascending' ? 1 : -1;
  return rows
    .map((row, index) => ({ row, index }))
    .sort((a, b) => {
      const diff = (Number(a.row[sort.key]) - Number(b.row[sort.key])) * factor;
      return diff !== 0 ? diff : a.index - b.index;
    })
    .map(({ row }) => row);
}

/** Clicking the sorted column flips it; a new column starts with the biggest numbers first. */
export function nextSort<K extends string>(current: SortState<K>, key: K): SortState<K> {
  if (current.key !== key) return { key, direction: 'descending' };
  return { key, direction: current.direction === 'descending' ? 'ascending' : 'descending' };
}

// ── Editorial activity ───────────────────────────────────────────────────────

const ACTION_PHRASES: Record<string, string> = {
  ARTICLE_CREATED: 'started',
  ARTICLE_SUBMITTED: 'submitted',
  REVIEW_STARTED: 'started reviewing',
  ARTICLE_APPROVED: 'approved',
  ARTICLE_CHANGES_REQUESTED: 'asked for changes to',
  ARTICLE_REJECTED: "didn't accept",
  ARTICLE_PUBLISHED: 'published',
  ARTICLE_REOPENED: 'reopened',
  ARTICLE_UPDATED: 'edited',
  ARTICLE_VERSION_RESTORED: 'restored an earlier version of',
  ARTICLE_DELETED: 'deleted',
};

/** ARTICLE_APPROVED → "approved"; unknown codes become plain lower-case words. */
export function activityPhrase(action: string): string {
  return ACTION_PHRASES[action] ?? humanize(action).toLowerCase();
}

const compactFmt = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });

/** Axis ticks: 950, 1.2K, 3M. */
export function compactNumber(n: number): string {
  return compactFmt.format(n);
}
