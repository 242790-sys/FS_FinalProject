/**
 * Shared Recharts styling (docs/07 §5). Every colour is a CSS variable, so SVG attributes
 * resolve against the current theme and switching light/dark repaints without a re-render.
 */
export type ChartTone = 'accent' | 'neutral' | 'hatched';

export const AXIS_TICK = { fill: 'var(--text-muted)', fontSize: 12 } as const;
export const GRID_STROKE = 'var(--border)';
export const SERIES_FILL: Record<Exclude<ChartTone, 'hatched'>, string> = {
  accent: 'var(--chart-accent)',
  neutral: 'var(--chart-neutral)',
};

export const TOOLTIP_PROPS = {
  contentStyle: {
    background: 'var(--surface)',
    border: '1px solid var(--border)',
    borderRadius: 8,
    color: 'var(--text)',
    fontVariantNumeric: 'tabular-nums',
  },
  labelStyle: { color: 'var(--text)', fontWeight: 700 },
  itemStyle: { color: 'var(--text)' },
} as const;

/** Animations stay short (≤ 200 ms) and are switched off for prefers-reduced-motion. */
export const ANIMATION_MS = 200;
export const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

/** `useId()` output made safe for `url(#…)` references. */
export function svgId(id: string, suffix: string): string {
  return `${id.replace(/[^a-zA-Z0-9_-]/g, '')}-${suffix}`;
}
