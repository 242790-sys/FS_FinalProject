import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { getErrorMessage } from '../../api/errors';
import { listNotifications } from '../../api/notifications';
import { NotificationItem } from '../../components/notifications/NotificationItem';
import { Button } from '../../components/ui/Button';
import { FormError } from '../../components/ui/Field';
import { EmptyState } from '../../components/ui/EmptyState';
import { Pagination } from '../../components/ui/Pagination';
import { PageLoader } from '../../components/ui/Spinner';
import { TabNav } from '../../components/ui/TabNav';
import { useNotifications } from '../../context/notifications';
import { useNow } from '../../hooks/useNow';
import { safeNotificationLink } from '../../lib/notifications';
import type { NotificationDto, PageMeta } from '../../types';
import '../../components/notifications/Notifications.css';

const LIMIT = 20;

/** Full notification list (docs/07 §4.1); the bell links here on narrow screens. */
export default function NotificationsPage() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const now = useNow();
  const { unreadCount, markRead, markAllRead, refresh } = useNotifications();
  const unreadOnly = params.get('filter') === 'unread';
  const page = Math.max(1, Number(params.get('page')) || 1);

  const [items, setItems] = useState<NotificationDto[] | null>(null);
  const [meta, setMeta] = useState<PageMeta | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [markingAll, setMarkingAll] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const requestKey = `${unreadOnly}:${page}:${reload}`;

  useEffect(() => {
    let cancelled = false;
    listNotifications({ unread: unreadOnly, page, limit: LIMIT })
      .then((res) => {
        if (cancelled) return;
        setItems(res.data);
        setMeta(res.meta);
        setError(null);
        setLoadedKey(requestKey);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(getErrorMessage(err, "Couldn't load notifications. Try again in a moment."));
        setLoadedKey(requestKey);
      });
    return () => {
      cancelled = true;
    };
    // requestKey is derived from these
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unreadOnly, page, reload]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const loading = loadedKey !== requestKey;

  function goToPage(p: number) {
    const next = new URLSearchParams(params);
    next.set('page', String(p));
    setParams(next, { replace: true });
  }

  function open(n: NotificationDto) {
    if (!n.readAt) {
      const readAt = new Date().toISOString();
      setItems((list) => list?.map((x) => (x.id === n.id ? { ...x, readAt } : x)) ?? list);
      markRead(n.id).catch(() => undefined);
    }
    const link = safeNotificationLink(n.link);
    if (link) navigate(link);
  }

  async function onMarkAll() {
    setMarkingAll(true);
    setActionError(null);
    try {
      await markAllRead();
      if (unreadOnly) setReload((r) => r + 1);
      else {
        const readAt = new Date().toISOString();
        setItems((list) => list?.map((x) => ({ ...x, readAt: x.readAt ?? readAt })) ?? list);
      }
    } catch (err) {
      setActionError(getErrorMessage(err, "Couldn't mark notifications as read. Try again."));
    } finally {
      setMarkingAll(false);
    }
  }

  const hasUnread = unreadCount > 0 || !!items?.some((n) => !n.readAt);

  return (
    <div className="page notifications-page">
      <title>Notifications · Sonder</title>
      <div className="page-header">
        <div>
          <h1>Notifications</h1>
          <p>{unreadCount > 0 ? `${unreadCount} unread` : 'No unread notifications'}</p>
        </div>
      </div>

      <div className="notifications-toolbar">
        <TabNav
          label="Filter notifications"
          current={unreadOnly ? 'unread' : 'all'}
          items={[
            { key: 'all', label: 'All', to: '/notifications' },
            { key: 'unread', label: 'Unread', to: '/notifications?filter=unread' },
          ]}
        />
        <Button size="sm" onClick={onMarkAll} busy={markingAll} disabled={!hasUnread}>
          Mark all as read
        </Button>
      </div>
      {actionError && <FormError>{actionError}</FormError>}

      {error && !loading ? (
        <>
          <FormError>{error}</FormError>
          <Button className="retry-button" onClick={() => setReload((r) => r + 1)}>
            Try again
          </Button>
        </>
      ) : items === null || (loading && items.length === 0) ? (
        <PageLoader label="Loading notifications…" />
      ) : items.length === 0 ? (
        <EmptyState message={unreadOnly ? "You're all caught up." : 'No notifications yet.'} />
      ) : (
        <>
          <ul className="notification-list" aria-label="Notifications" aria-busy={loading}>
            {items.map((n) => (
              <li key={n.id}>
                <NotificationItem notification={n} now={now} onOpen={open} />
              </li>
            ))}
          </ul>
          {meta && meta.totalPages > 1 && (
            <Pagination
              page={meta.page}
              totalPages={meta.totalPages}
              total={meta.total}
              limit={meta.limit}
              onPageChange={goToPage}
              label="Notification pages"
            />
          )}
        </>
      )}
    </div>
  );
}
