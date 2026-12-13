import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import './Chart.css';

export interface ChartSeries<K extends string> {
  key: K;
  label: string;
  /** `accent`: pale green on dark, publication green on light. `neutral`: muted grey. */
  tone: 'accent' | 'neutral';
}

interface GroupedBarChartProps<K extends string> {
  data: (Record<K, number> & { name: string })[];
  series: ChartSeries<K>[];
  /** Describes the chart for screen readers; point them at the table with the same numbers. */
  label: string;
  height?: number;
}

const FILL = { accent: 'var(--chart-accent)', neutral: 'var(--chart-neutral)' } as const;

/**
 * Small Recharts bar chart following docs/07 §5: neutral grid, muted axes, the accent series in
 * pale green (dark) / publication green (light), no gradients. Always pair it with a table.
 */
export function GroupedBarChart<K extends string>({
  data,
  series,
  label,
  height = 240,
}: GroupedBarChartProps<K>) {
  return (
    <figure className="chart">
      <div className="chart-plot" role="img" aria-label={label}>
        <ResponsiveContainer width="100%" height={height}>
          <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -16 }}>
            <CartesianGrid stroke="var(--border)" vertical={false} />
            <XAxis
              dataKey="name"
              tick={{ fill: 'var(--text-muted)', fontSize: 12 }}
              axisLine={{ stroke: 'var(--border)' }}
              tickLine={false}
              interval={0}
            />
            <YAxis
              allowDecimals={false}
              tick={{ fill: 'var(--text-muted)', fontSize: 12 }}
              axisLine={false}
              tickLine={false}
            />
            <Tooltip
              cursor={{ fill: 'var(--surface)' }}
              contentStyle={{
                background: 'var(--surface)',
                border: '1px solid var(--border)',
                borderRadius: 8,
                color: 'var(--text)',
              }}
              labelStyle={{ color: 'var(--text)', fontWeight: 700 }}
              itemStyle={{ color: 'var(--text)' }}
            />
            {series.map((s) => (
              <Bar
                key={s.key}
                dataKey={s.key}
                name={s.label}
                fill={FILL[s.tone]}
                radius={[2, 2, 0, 0]}
                isAnimationActive={false}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
      <figcaption className="chart-legend">
        {series.map((s) => (
          <span key={s.key} className="chart-legend-item">
            <span className={`chart-swatch is-${s.tone}`} aria-hidden="true" />
            {s.label}
          </span>
        ))}
      </figcaption>
    </figure>
  );
}
