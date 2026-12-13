import { useId, useState, type ReactNode } from 'react';
import { Button } from '../ui/Button';

export interface FallbackColumn<Row> {
  key: string;
  label: string;
  /** Right-aligned with tabular figures. */
  numeric?: boolean;
  render: (row: Row) => ReactNode;
}

interface ChartTableFallbackProps<Row> {
  caption: string;
  columns: FallbackColumn<Row>[];
  rows: Row[];
  rowKey: (row: Row) => string;
}

/**
 * The chart's numbers as a table (FR-10.4). Screen readers always get it; sighted users open
 * it with "Show as table". It scrolls inside its own container on narrow screens.
 */
export function ChartTableFallback<Row>({
  caption,
  columns,
  rows,
  rowKey,
}: ChartTableFallbackProps<Row>) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className="chart-table">
      <Button
        variant="secondary"
        size="sm"
        className="chart-table-toggle"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((v) => !v)}
      >
        {open ? 'Hide table' : 'Show as table'}
      </Button>
      <div id={id} className={open ? 'table-scroll chart-table-body' : 'visually-hidden'}>
        <table className="stats-table">
          <caption className="visually-hidden">{caption}</caption>
          <thead>
            <tr>
              {columns.map((c) => (
                <th key={c.key} scope="col" className={c.numeric ? 'num' : undefined}>
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={rowKey(row)}>
                {columns.map((c, i) =>
                  i === 0 ? (
                    <th key={c.key} scope="row">
                      {c.render(row)}
                    </th>
                  ) : (
                    <td key={c.key} className={c.numeric ? 'num' : undefined}>
                      {c.render(row)}
                    </td>
                  ),
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
