import { Link } from 'react-router';
import './TabNav.css';

export interface TabNavItem {
  key: string;
  label: string;
  to: string;
}

/**
 * A row of feed/status tabs that are links (the URL holds the choice, so it can be
 * shared and survives a reload). The current tab has an ink underline, bold text + aria-current.
 */
export function TabNav({
  items,
  current,
  label,
}: {
  items: TabNavItem[];
  current: string;
  label: string;
}) {
  return (
    <nav className="tab-nav" aria-label={label}>
      <ul>
        {items.map((item) => (
          <li key={item.key}>
            <Link
              to={item.to}
              className="tab-link"
              aria-current={item.key === current ? 'page' : undefined}
              replace
            >
              {item.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
