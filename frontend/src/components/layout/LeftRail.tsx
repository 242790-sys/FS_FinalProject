import { NavLink } from 'react-router';
import { useAuth } from '../../context/auth';
import { navGroupsFor } from '../../routes/navigation';
import './LeftRail.css';

interface LeftRailProps {
  collapsed?: boolean;
  /** Called after a link is chosen (closes the mobile drawer). */
  onNavigate?: () => void;
  id?: string;
}

export function LeftRail({ collapsed = false, onNavigate, id = 'left-rail' }: LeftRailProps) {
  const { user } = useAuth();
  const groups = navGroupsFor(user?.role);

  return (
    <nav
      id={id}
      className={`left-rail on-rail${collapsed ? ' is-collapsed' : ''}`}
      aria-label="Main"
    >
      {groups.map((group) => (
        <div key={group.id} className="rail-group">
          {group.label && (
            <h2 className="rail-group-label" id={`rail-${group.id}`}>
              {group.label}
            </h2>
          )}
          <ul aria-labelledby={group.label ? `rail-${group.id}` : undefined}>
            {group.items.map(({ label, to, icon: Icon, end }) => (
              <li key={to}>
                <NavLink
                  to={to}
                  end={end}
                  className="rail-link"
                  onClick={onNavigate}
                  title={collapsed ? label : undefined}
                >
                  <Icon size={20} aria-hidden="true" strokeWidth={1.75} />
                  <span className="rail-link-label">{label}</span>
                </NavLink>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}
