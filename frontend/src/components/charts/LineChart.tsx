import {
  CartesianGrid,
  Line,
  LineChart as RechartsLineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { compactNumber, formatNumber, longDay, shortDay, weekLabel } from '../../lib/analytics';
import { ChartTableFallback } from './ChartTableFallback';
import {
  ANIMATION_MS,
  AXIS_TICK,
  GRID_STROKE,
  REDUCED_MOTION_QUERY,
  SERIES_FILL,
  TOOLTIP_PROPS,
} from './chartTheme';
import './Chart.css';

export interface TimePoint {
  /** `YYYY-MM-DD` (a day, or the Monday that starts a week). */
  date: string;
  value: number;
}

interface LineChartProps {
  data: TimePoint[];
  /** Name of the measure: "Views". */
  valueLabel: string;
  /** Short description for screen readers. The table fallback carries the numbers. */
  label: string;
  /** Daily points ("Mar 4") or weekly points ("Week of Mar 2"). */
  interval?: 'day' | 'week';
  height?: number;
}

/**
 * One series over time (docs/07 §5): neutral grid, muted axes, a 2 px line in the accent
 * colour, readable dates, a hover tooltip and a "Show as table" fallback with the same data.
 */
export function LineChart({
  data,
  valueLabel,
  label,
  interval = 'day',
  height = 240,
}: LineChartProps) {
  const reduceMotion = useMediaQuery(REDUCED_MOTION_QUERY);
  const full = interval === 'week' ? weekLabel : longDay;
  return (
    <figure className="chart">
      <div className="chart-plot" role="img" aria-label={label}>
        <ResponsiveContainer width="100%" height={height}>
          <RechartsLineChart
            data={data}
            margin={{ top: 8, right: 12, bottom: 0, left: -8 }}
            accessibilityLayer={false}
          >
            <CartesianGrid stroke={GRID_STROKE} vertical={false} />
            <XAxis
              dataKey="date"
              tickFormatter={(d: string) => shortDay(d)}
              tick={AXIS_TICK}
              axisLine={{ stroke: GRID_STROKE }}
              tickLine={false}
              minTickGap={24}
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
              cursor={{ stroke: GRID_STROKE }}
              labelFormatter={(d) => full(String(d))}
              formatter={(v) => [formatNumber(Number(v)), valueLabel]}
            />
            <Line
              type="linear"
              dataKey="value"
              name={valueLabel}
              stroke={SERIES_FILL.accent}
              strokeWidth={2}
              dot={false}
              activeDot={{ r: 4, stroke: 'var(--canvas)', strokeWidth: 2 }}
              isAnimationActive={!reduceMotion}
              animationDuration={ANIMATION_MS}
            />
          </RechartsLineChart>
        </ResponsiveContainer>
      </div>
      <ChartTableFallback
        caption={`${valueLabel} by ${interval}`}
        rows={data}
        rowKey={(p) => p.date}
        columns={[
          {
            key: 'date',
            label: interval === 'week' ? 'Week' : 'Date',
            render: (p) => full(p.date),
          },
          {
            key: 'value',
            label: valueLabel,
            numeric: true,
            render: (p) => formatNumber(p.value),
          },
        ]}
      />
    </figure>
  );
}
