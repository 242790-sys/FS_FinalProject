import { Bell } from 'lucide-react';
import {
  useEffect,
  useId,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { Link, useNavigate } from 'react-router';
import { getErrorMessage } from '../../api/errors';
import { listNotifications } from '../../api/notifications';
import { countLabel, useNotifications } from '../../context/notifications';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { useNow } from '../../hooks/useNow';
import { bellLabel, safeNotificationLink } from '../../lib/notifications';
import type { NotificationDto } from '../../types';
import { FormError } from '../ui/Field';
import { NotificationItem } from './NotificationItem';
import './Notifications.css';

const PANEL_LIMIT = 10;

/**
 * Top-bar bell with a text unread count (docs/07 §3, FR-09.4).
 * Desktop: opens a popover panel. Below 768 px: a link to the full /notifications page.
 */
export function NotificationBell() {
  const isNarrow = useMediaQuery('(max-width: 767px)');
  const { unreadCount } = useNotifications();
  const badge =
    unreadCount > 0 ? (
      <span className="bell-count" aria-hidden="true">
        {countLabel(unreadCount)}
      </span>
    ) : null;

  if (isNarrow) {
    return (
      <Link
        to="/notifications"
        className="btn btn-ghost bell-button"
        aria-label={bellLabel(unreadCount)}
      >
        <Bell size={20} aria-hidden="true" />
        {badge}
      </Link>
    );
  }
  return <BellPopover badge={badge} />;
}

type ListState =
  | { kind: 'loading' }
  | { kind: 'ready'; items: NotificationDto[] }
  | { kind: 'error'; message: string };

function BellPopover({ badge }: { badge: ReactNode }) {
  const { unreadCount, refresh, markRead, markAllRead } = useNotifications();
  const navigate = useNavigate();
  const now = useNow();
  const panelId = useId();
  const headingId = useId();
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<ListState>({ kind: 'loading' });
  const [markingAll, setMarkingAll] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    panelRef.current?.focus();
    listNotifications({ page: 1, limit: PANEL_LIMIT })
      .then((res) => !cancelled && setList({ kind: 'ready', items: res.data }))
      .catch(
        (err) =>
          !cancelled &&
          setList({
            kind: 'error',
            message: getErrorMessage(err, "Couldn't load notifications. Try again in a moment."),
          }),
      );
    void refresh();

    function onPointer(e: PointerEvent) {
      const target = e.target as Node;
      if (!panelRef.current?.contains(target) && !buttonRef.current?.contains(target))
        setOpen(false);
    }
    document.addEventListener('pointerdown', onPointer);
    return () => {
      cancelled = true;
      document.removeEventListener('pointerdown', onPointer);
    };
  }, [open, refresh]);

  function toggle() {
    if (!open) {
      setList({ kind: 'loading' });
      setActionError(null);
    }
    setOpen((v) => !v);
  }

  function close(returnFocus = true) {
    setOpen(false);
    if (returnFocus) buttonRef.current?.focus();
  }

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
    }
  }

  function onBlur(e: FocusEvent<HTMLDivElement>) {
    const next = e.relatedTarget as Node | null;
    // Tabbing out of the panel (not to the bell) closes it.
    if (next && !panelRef.current?.contains(next) && !buttonRef.current?.contains(next))
      setOpen(false);
  }

  function openItem(n: NotificationDto) {
    const link = safeNotificationLink(n.link);
    if (!n.readAt) {
      setList((s) =>
        s.kind === 'ready'
          ? {
              kind: 'ready',
              items: s.items.map((x) =>
                x.id === n.id ? { ...x, readAt: new Date().toISOString() } : x,
              ),
            }
          : s,
      );
      // Navigation never waits on (or fails because of) the read receipt.
      markRead(n.id).catch(() => undefined);
    }
    if (link) {
      close(false);
      navigate(link);
    }
  }

  async function onMarkAll() {
    setMarkingAll(true);
    setActionError(null);
    try {
      await markAllRead();
      const readAt = new Date().toISOString();
      setList((s) =>
        s.kind === 'ready'
          ? { kind: 'ready', items: s.items.map((x) => ({ ...x, readAt: x.readAt ?? readAt })) }
          : s,
      );
    } catch (err) {
      setActionError(getErrorMessage(err, "Couldn't mark notifications as read. Try again."));
    } finally {
      setMarkingAll(false);
    }
  }

  const hasUnread = unreadCount > 0 || (list.kind === 'ready' && list.items.some((n) => !n.readAt));

  return (
    <div className="bell">
      <button
        ref={buttonRef}
        type="button"
        className="btn btn-ghost bell-button"
        aria-label={bellLabel(unreadCount)}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-haspopup="dialog"
        onClick={toggle}
      >
        <Bell size={20} aria-hidden="true" />
        {badge}
      </button>
      {open && (
        <div
          ref={panelRef}
          id={panelId}
          className="notification-panel"
          role="dialog"
          aria-labelledby={headingId}
          tabIndex={-1}
          onKeyDown={onKeyDown}
          onBlur={onBlur}
        >
          <div className="notification-panel-header">
            <h2 id={headingId}>Notifications</h2>
            <button
              type="button"
              className="link-button"
              onClick={onMarkAll}
              disabled={!hasUnread || markingAll}
            >
              {markingAll ? 'Marking…' : 'Mark all as read'}
            </button>
          </div>
          {actionError && <FormError>{actionError}</FormError>}
          <div className="notification-panel-body">
            {list.kind === 'loading' && (
              <p className="notification-panel-status" role="status">
                Loading notifications…
              </p>
            )}
            {list.kind === 'error' && <FormError>{list.message}</FormError>}
            {list.kind === 'ready' && list.items.length === 0 && (
              <p className="notification-panel-status">You're all caught up.</p>
            )}
            {list.kind === 'ready' && list.items.length > 0 && (
              <ul className="notification-list" aria-labelledby={headingId}>
                {list.items.map((n) => (
                  <li key={n.id}>
                    <NotificationItem notification={n} now={now} onOpen={openItem} />
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="notification-panel-footer">
            <Link to="/notifications" className="link-button" onClick={() => close(false)}>
              See all notifications
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
