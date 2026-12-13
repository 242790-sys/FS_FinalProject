import type { ChartTone } from './chartTheme';

/** Legend key that matches the bar: solid green, solid grey, or diagonal hatch. */
export function ChartSwatch({ tone }: { tone: ChartTone }) {
  return (
    <svg className={`chart-swatch is-${tone}`} width="12" height="12" aria-hidden="true">
      {tone === 'hatched' ? (
        <>
          <rect x="0.5" y="0.5" width="11" height="11" rx="2" className="swatch-hatch-bg" />
          <path d="M-1 3 L3 -1 M-1 9 L9 -1 M3 13 L13 3 M9 13 L13 9" className="swatch-hatch" />
        </>
      ) : (
        <rect width="12" height="12" rx="2" />
      )}
    </svg>
  );
}
