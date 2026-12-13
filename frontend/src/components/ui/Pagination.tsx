import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useId } from 'react';
import './Pagination.css';

export interface PaginationProps {
  page: number;
  totalPages: number;
  total: number;
  limit: number;
  onPageChange: (page: number) => void;
  onLimitChange?: (limit: number) => void;
  pageSizes?: number[];
  label?: string;
}

function pageList(page: number, totalPages: number): (number | 'gap')[] {
  const pages = new Set([1, totalPages, page - 1, page, page + 1]);
  const sorted = [...pages].filter((p) => p >= 1 && p <= totalPages).sort((a, b) => a - b);
  const result: (number | 'gap')[] = [];
  sorted.forEach((p, i) => {
    if (i > 0 && p - sorted[i - 1] > 1) result.push('gap');
    result.push(p);
  });
  return result;
}

/** Numbered pages with a page-size select, for tables (docs/07 §5). */
export function Pagination({
  page,
  totalPages,
  total,
  limit,
  onPageChange,
  onLimitChange,
  pageSizes = [10, 20, 50],
  label = 'Pagination',
}: PaginationProps) {
  const sizeId = useId();
  const first = total === 0 ? 0 : (page - 1) * limit + 1;
  const last = Math.min(page * limit, total);

  return (
    <div className="pagination">
      <p className="pagination-summary">
        {total === 0 ? 'No results' : `Showing ${first}–${last} of ${total}`}
      </p>
      {totalPages > 1 && (
        <nav aria-label={label}>
          <ul className="pagination-pages">
            <li>
              <button
                type="button"
                className="page-btn"
                onClick={() => onPageChange(page - 1)}
                disabled={page <= 1}
              >
                <ChevronLeft size={16} aria-hidden="true" />
                <span>Previous</span>
              </button>
            </li>
            {pageList(page, totalPages).map((p, i) =>
              p === 'gap' ? (
                <li key={`gap-${i}`} className="page-gap" aria-hidden="true">
                  …
                </li>
              ) : (
                <li key={p}>
                  <button
                    type="button"
                    className="page-btn page-num"
                    aria-current={p === page ? 'page' : undefined}
                    aria-label={`Page ${p}`}
                    onClick={() => onPageChange(p)}
                  >
                    {p}
                  </button>
                </li>
              ),
            )}
            <li>
              <button
                type="button"
                className="page-btn"
                onClick={() => onPageChange(page + 1)}
                disabled={page >= totalPages}
              >
                <span>Next</span>
                <ChevronRight size={16} aria-hidden="true" />
              </button>
            </li>
          </ul>
        </nav>
      )}
      {onLimitChange && (
        <div className="pagination-size">
          <label htmlFor={sizeId}>Rows per page</label>
          <select
            id={sizeId}
            className="input select"
            value={limit}
            onChange={(e) => onLimitChange(Number(e.target.value))}
          >
            {pageSizes.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>
      )}
    </div>
  );
}
