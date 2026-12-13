import { Menu, PanelRight, PenSquare, Search } from 'lucide-react';
import type { Ref } from 'react';
import { Link } from 'react-router';
import { NotificationBell } from '../notifications/NotificationBell';
import { useAuth } from '../../context/auth';
import { WRITE_ROLES } from '../../routes/navigation';
import { Button, ButtonLink } from '../ui/Button';
import { AvatarMenu } from './AvatarMenu';
import { Logo } from './Logo';
import { SearchField } from './SearchField';
import './TopBar.css';

interface TopBarProps {
  menuButtonRef: Ref<HTMLButtonElement>;
  menuExpanded: boolean;
  menuControls: string;
  onMenu: () => void;
  rightRailOpen: boolean;
  onToggleRightRail: () => void;
}

export function TopBar({
  menuButtonRef,
  menuExpanded,
  menuControls,
  onMenu,
  rightRailOpen,
  onToggleRightRail,
}: TopBarProps) {
  const { user, status } = useAuth();
  const canWrite = !!user && WRITE_ROLES.includes(user.role);

  return (
    <header className="topbar">
      <div className="topbar-start">
        <Button
          ref={menuButtonRef}
          variant="ghost"
          aria-label="Menu"
          aria-expanded={menuExpanded}
          aria-controls={menuControls}
          onClick={onMenu}
        >
          <Menu size={22} aria-hidden="true" />
        </Button>
        <Logo />
      </div>

      <SearchField className="topbar-search" />

      <div className="topbar-end">
        <Link to="/search" className="btn btn-ghost topbar-search-link" aria-label="Search">
          <Search size={20} aria-hidden="true" />
        </Link>
        <Button
          variant="ghost"
          className="topbar-rail-toggle"
          aria-label={rightRailOpen ? 'Hide side panel' : 'Show side panel'}
          aria-expanded={rightRailOpen}
          aria-controls="right-rail"
          onClick={onToggleRightRail}
        >
          <PanelRight size={20} aria-hidden="true" />
        </Button>
        {user ? (
          <>
            {canWrite && (
              <ButtonLink
                to="/write"
                variant="primary"
                className="topbar-write"
                icon={<PenSquare size={18} aria-hidden="true" />}
              >
                <span className="topbar-write-label">Write</span>
              </ButtonLink>
            )}
            <NotificationBell />
            <AvatarMenu user={user} />
          </>
        ) : status === 'anonymous' ? (
          <>
            <ButtonLink to="/login" variant="secondary" className="topbar-login">
              Log in
            </ButtonLink>
            <ButtonLink to="/register" variant="primary">
              Get started
            </ButtonLink>
          </>
        ) : null}
      </div>
    </header>
  );
}
