import { useId } from 'react';
import {
  Bar,
  BarChart as RechartsBarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { compactNumber, formatNumber, shortDay, weekLabel } from '../../lib/analytics';
import { ChartTableFallback } from './ChartTableFallback';
import {
  ANIMATION_MS,
  AXIS_TICK,
  GRID_STROKE,
  REDUCED_MOTION_QUERY,
  SERIES_FILL,
  TOOLTIP_PROPS,
  svgId,
  type ChartTone,
} from './chartTheme';
import { ChartSwatch } from './ChartSwatch';
import './Chart.css';

export interface BarSeries<K extends string> {
  key: K;
  label: string;
  /** accent: green · neutral: muted grey · hatched: diagonal lines (told apart without colour). */
  tone: ChartTone;
}

type WeekRow<K extends string> = Record<K, number> & { week: string };

interface BarChartProps<K extends string> {
  /** One row per week (`week` = Monday, `YYYY-MM-DD`). */
  data: WeekRow<K>[];
  series: BarSeries<K>[];
  /** Short description for screen readers. The table fallback carries the numbers. */
  label: string;
  /** Stack the series in one bar per week. */
  stacked?: boolean;
  height?: number;
}

/**
 * Weekly bars, one series or several stacked (docs/07 §5). Several series always get a text
 * legend, and the third tone is a hatch pattern so the series never differ by colour alone.
 */
export function BarChart<K extends string>({
  data,
  series,
  label,
  stacked = false,
  height = 240,
}: BarChartProps<K>) {
  const reduceMotion = useMediaQuery(REDUCED_MOTION_QUERY);
  const hatchId = svgId(useId(), 'hatch');
  const fillFor = (tone: ChartTone) =>
    tone === 'hatched' ? `url(#${hatchId})` : SERIES_FILL[tone];
  const multi = series.length > 1;

  return (
    <figure className="chart">
      <div className="chart-plot" role="img" aria-label={label}>
        <ResponsiveContainer width="100%" height={height}>
          <RechartsBarChart
            data={data}
            margin={{ top: 8, right: 12, bottom: 0, left: -8 }}
            accessibilityLayer={false}
          >
            <defs>
              <pattern
                id={hatchId}
                width="6"
                height="6"
                patternUnits="userSpaceOnUse"
                patternTransform="rotate(45)"
              >
                <rect width="6" height="6" fill="var(--canvas)" />
                <line x1="0" y1="0" x2="0" y2="6" stroke="var(--text-muted)" strokeWidth="2" />
              </pattern>
            </defs>
            <CartesianGrid stroke={GRID_STROKE} vertical={false} />
            <XAxis
              dataKey="week"
              tickFormatter={(d: string) => shortDay(d)}
              tick={AXIS_TICK}
              axisLine={{ stroke: GRID_STROKE }}
              tickLine={false}
              minTickGap={16}
              interval="preserveStartEnd"
            />
            <YAxis
              allowDecimals={false}
              tickFormatter={(n: number) => compactNumber(n)}
              tick={AXIS_TICK}
              axisLine={false}
              tickLine={false}
              width={44}
            />
            <Tooltip
              {...TOOLTIP_PROPS}
              cursor={{ fill: 'var(--surface)' }}
              labelFormatter={(d) => weekLabel(String(d))}
              formatter={(v, name) => [formatNumber(Number(v)), String(name)]}
            />
            {series.map((s, i) => (
              <Bar
                key={s.key}
                dataKey={s.key}
                name={s.label}
                stackId={stacked ? 'stack' : undefined}
                fill={fillFor(s.tone)}
                stroke={s.tone === 'hatched' ? 'var(--text-muted)' : 'var(--canvas)'}
                strokeWidth={1}
                maxBarSize={32}
                radius={!stacked || i === series.length - 1 ? [4, 4, 0, 0] : 0}
                isAnimationActive={!reduceMotion}
                animationDuration={ANIMATION_MS}
              />
            ))}
          </RechartsBarChart>
        </ResponsiveContainer>
      </div>
      {multi && (
        <figcaption className="chart-legend">
          {series.map((s) => (
            <span key={s.key} className="chart-legend-item">
              <ChartSwatch tone={s.tone} />
              {s.label}
            </span>
          ))}
        </figcaption>
      )}
      <ChartTableFallback
        caption={label}
        rows={data}
        rowKey={(r) => r.week}
        columns={[
          { key: 'week', label: 'Week', render: (r) => weekLabel(r.week) },
          ...series.map((s) => ({
            key: s.key,
            label: s.label,
            numeric: true,
            render: (r: WeekRow<K>) => formatNumber(r[s.key]),
          })),
        ]}
      />
    </figure>
  );
}
