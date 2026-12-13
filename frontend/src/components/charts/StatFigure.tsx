import { ArrowDownRight, ArrowRight, ArrowUpRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { changeDirection, changeText, formatNumber } from '../../lib/analytics';
import type { AnalyticsRange } from '../../types';
import './StatFigure.css';

interface StatFigureProps {
  label: string;
  value: number | string;
  /** Compare with the previous period of the same length; the change is written out in words. */
  comparison?: { previous: number | null | undefined; range: AnalyticsRange };
  /** Extra line under the number (a link, a note). */
  note?: ReactNode;
}

const ICONS = { up: ArrowUpRight, down: ArrowDownRight, flat: ArrowRight } as const;

/** Label, big number, and an optional change line ("Up 12% vs previous 30 days"). */
export function StatFigure({ label, value, comparison, note }: StatFigureProps) {
  const numeric = typeof value === 'number';
  const direction = comparison && numeric ? changeDirection(value, comparison.previous) : null;
  const Icon = direction ? ICONS[direction] : null;
  return (
    <div className="stat-figure">
      <dt>{label}</dt>
      <dd className="stat-value">{numeric ? formatNumber(value) : value}</dd>
      {comparison && numeric && (
        <dd className="stat-change">
          {Icon && <Icon size={14} aria-hidden="true" />}
          <span>{changeText(value, comparison.previous, comparison.range)}</span>
        </dd>
      )}
      {note && <dd className="stat-note">{note}</dd>}
    </div>
  );
}

/** A row of figures as one description list: plain text, no card per number (docs/07 §4.4). */
export function StatFigures({ label, children }: { label?: string; children: ReactNode }) {
  return (
    <dl className="stat-figures" aria-label={label}>
      {children}
    </dl>
  );
}
