import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { BellIcon, XMarkIcon } from '@heroicons/react/24/outline';
import api from '../services/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { cn } from '../utils/cn.js';
import ErrorState from './ui/ErrorState.jsx';
import Skeleton from './ui/Skeleton.jsx';

export const UNREAD_POLL_INTERVAL_MS = 30_000;
export const NOTIFICATIONS_UPDATED_EVENT = 'civiclink:notifications-updated';

/**
 * Notification bell for the nav header.
 * Polls GET /api/notifications/unread-count on mount and every 30 s while
 * authenticated; clears the interval on logout/unmount. Clicking the bell opens
 * a frosted-glass notification drawer backed by GET /api/notifications.
 */
export default function NotificationBell() {
  const { isAuthenticated } = useAuth();
  const [count, setCount] = useState(0);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [loadingNotifications, setLoadingNotifications] = useState(false);
  const [notificationError, setNotificationError] = useState(null);
  const bellRef = useRef(null);
  const restoreFocusRef = useRef(null);

  const refreshCount = useCallback(() => {
    return api
      .get('/api/notifications/unread-count')
      .then((res) => {
        const next = Number(res && res.data && res.data.count);
        setCount(Number.isFinite(next) ? next : 0);
      })
      .catch(() => {
        // A failed background poll should not break the nav bar.
      });
  }, []);

  useEffect(() => {
    if (!isAuthenticated) {
      setCount(0);
      setDrawerOpen(false);
      return undefined;
    }

    refreshCount();
    const intervalId = setInterval(refreshCount, UNREAD_POLL_INTERVAL_MS);

    const handleUpdated = () => {
      refreshCount();
    };
    window.addEventListener(NOTIFICATIONS_UPDATED_EVENT, handleUpdated);

    return () => {
      clearInterval(intervalId);
      window.removeEventListener(NOTIFICATIONS_UPDATED_EVENT, handleUpdated);
    };
  }, [isAuthenticated, refreshCount]);

  const loadDrawerNotifications = useCallback(() => {
    setLoadingNotifications(true);
    setNotificationError(null);
    api
      .get('/api/notifications')
      .then((res) => {
        const data = res && res.data;
        const list = Array.isArray(data) ? data : (data && data.notifications) || [];
        setNotifications(list.slice(0, 10));
      })
      .catch(() => {
        setNotificationError('Failed to load notifications.');
      })
      .finally(() => setLoadingNotifications(false));
  }, []);

  const openDrawer = () => {
    setDrawerOpen(true);
    loadDrawerNotifications();
  };

  const closeDrawer = () => setDrawerOpen(false);

  useEffect(() => {
    if (!drawerOpen) return undefined;
    restoreFocusRef.current = document.activeElement;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setDrawerOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      const target = restoreFocusRef.current || bellRef.current;
      if (target && typeof target.focus === 'function') {
        target.focus();
      }
    };
  }, [drawerOpen]);

  const label = count > 0 ? `Notifications (${count} unread)` : 'Notifications';

  return (
    <>
      <button
        ref={bellRef}
        type="button"
        className="relative inline-flex h-10 w-10 items-center justify-center rounded-control text-ink-secondary transition-colors duration-150 hover:bg-canvas hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2"
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={drawerOpen}
        title={label}
        onClick={openDrawer}
      >
        <BellIcon className="h-5 w-5" aria-hidden="true" />
        {count > 0 && (
          <span
            className="absolute -right-0.5 -top-0.5 inline-flex min-h-[18px] min-w-[18px] items-center justify-center rounded-full bg-attention px-1 text-xs font-semibold leading-none text-ink"
            data-testid="unread-count"
          >
            {count}
          </span>
        )}
      </button>

      {drawerOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex justify-end bg-ink/20"
            onClick={closeDrawer}
            data-testid="notification-drawer-overlay"
          >
            <aside
              role="dialog"
              aria-modal="true"
              aria-label="Notifications"
              data-testid="notification-drawer"
              className="notification-drawer glass rounded-modal shadow-panel h-full w-full max-w-sm overflow-y-auto border border-line p-4 animate-slideDown sm:my-3 sm:mr-3 sm:h-[calc(100%-1.5rem)]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="mb-4 flex items-center justify-between gap-3">
                <h2 className="m-0 text-xl font-semibold text-ink">Notifications</h2>
                <button
                  type="button"
                  onClick={closeDrawer}
                  aria-label="Close notifications"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-control text-ink-secondary transition-colors duration-150 hover:bg-canvas hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                >
                  <XMarkIcon className="h-5 w-5" aria-hidden="true" />
                </button>
              </div>

              {notificationError && (
                <ErrorState
                  title="Couldn’t load notifications"
                  message={notificationError}
                  onRetry={loadDrawerNotifications}
                  className="mb-3"
                />
              )}

              {loadingNotifications ? (
                <div className="flex flex-col gap-2" role="status" aria-live="polite">
                  <span className="sr-only">Loading notifications…</span>
                  <Skeleton className="h-16 w-full" />
                  <Skeleton className="h-16 w-full" />
                </div>
              ) : notifications.length === 0 && !notificationError ? (
                <p className="m-0 rounded-card border border-dashed border-line bg-surface px-4 py-5 text-sm text-ink-secondary">
                  You’re all caught up. New updates about your reports will appear here.
                </p>
              ) : (
                <ul className="m-0 flex list-none flex-col gap-2 p-0">
                  {notifications.map((notification) => (
                    <li
                      key={notification.id}
                      className={cn(
                        'rounded-card border px-3 py-2.5',
                        notification.is_read
                          ? 'border-line bg-surface/70'
                          : 'border-brand/25 bg-brand-light'
                      )}
                    >
                      <p className="m-0 text-sm font-semibold text-ink">{notification.title}</p>
                      {notification.body && (
                        <p className="mt-1 mb-0 text-xs text-ink-secondary">
                          {notification.body}
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              )}

              <div className="mt-4 border-t border-line pt-3">
                <Link
                  to="/notifications"
                  onClick={closeDrawer}
                  className="text-sm font-semibold text-brand transition-colors duration-150 hover:text-brand-hover"
                >
                  View all notifications
                </Link>
              </div>
            </aside>
          </div>,
          document.body
        )}
    </>
  );
}
