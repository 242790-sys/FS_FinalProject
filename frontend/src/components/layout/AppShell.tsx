import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Outlet, useLocation } from 'react-router';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { PageLoader } from '../ui/Spinner';
import { LeftRail } from './LeftRail';
import { MobileDrawer } from './MobileDrawer';
import { RightRail } from './RightRail';
import { RightRailTargetContext } from './rightRailContext';
import { TopBar } from './TopBar';
import './AppShell.css';

/**
 * Top bar + left rail (nav) + main + right rail (aside), docs/07 §3.
 * ≥ 1280: three regions · 768–1279: right rail is a toggleable panel ·
 * < 768: left rail becomes a drawer and right-rail content sits below main.
 */
export function AppShell() {
  const isMobile = useMediaQuery('(max-width: 767px)');
  const [collapsed, setCollapsed] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [rightOpen, setRightOpen] = useState(false);
  const [railTarget, setRailTarget] = useState<HTMLDivElement | null>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const location = useLocation();

  // Close transient panels when the route changes.
  const [lastPath, setLastPath] = useState(location.pathname);
  if (lastPath !== location.pathname) {
    setLastPath(location.pathname);
    setDrawerOpen(false);
    setRightOpen(false);
  }

  // Route change: move focus to the new page (not on first load) so keyboard and
  // screen-reader users start at the content instead of the link they just used.
  const mainRef = useRef<HTMLElement>(null);
  const firstPath = useRef(true);
  useEffect(() => {
    if (firstPath.current) {
      firstPath.current = false;
      return;
    }
    const frame = requestAnimationFrame(() => {
      const main = mainRef.current;
      if (!main) return;
      // Leave focus alone if the page already placed it (e.g. an editor's title field).
      const placed = main.contains(document.activeElement);
      if (!placed) main.focus({ preventScroll: true });
      // A link to part of a page (a comment) may already have landed there: don't undo it.
      else if (window.location.hash) return;
      try {
        window.scrollTo({ top: 0 });
      } catch {
        // Not available (tests).
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [location.pathname]);

  useEffect(() => {
    if (!rightOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setRightOpen(false);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [rightOpen]);

  const onMenu = useCallback(() => {
    if (isMobile) setDrawerOpen(true);
    else setCollapsed((c) => !c);
  }, [isMobile]);

  return (
    <RightRailTargetContext.Provider value={railTarget}>
      <div
        className="shell"
        data-collapsed={collapsed || undefined}
        data-right-open={rightOpen || undefined}
      >
        <a href="#main" className="skip-link">
          Skip to content
        </a>
        <TopBar
          menuButtonRef={menuButtonRef}
          menuExpanded={isMobile ? drawerOpen : !collapsed}
          menuControls={isMobile ? 'mobile-nav' : 'left-rail'}
          onMenu={onMenu}
          rightRailOpen={rightOpen}
          onToggleRightRail={() => setRightOpen((v) => !v)}
        />
        <div className="shell-body">
          {isMobile ? (
            <MobileDrawer open={drawerOpen} onClose={() => setDrawerOpen(false)} id="mobile-nav">
              <LeftRail id="left-rail" onNavigate={() => setDrawerOpen(false)} />
            </MobileDrawer>
          ) : (
            <div className="shell-left">
              <LeftRail collapsed={collapsed} />
            </div>
          )}
          <main id="main" className="shell-main" tabIndex={-1} ref={mainRef}>
            <Suspense fallback={<PageLoader />}>
              <Outlet />
            </Suspense>
          </main>
          <RightRail slotRef={setRailTarget} open={rightOpen} onClose={() => setRightOpen(false)} />
        </div>
      </div>
    </RightRailTargetContext.Provider>
  );
}
