import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../services/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { cn } from '../utils/cn.js';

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
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setDrawerOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [drawerOpen]);

  const label = count > 0 ? `Notifications (${count} unread)` : 'Notifications';

  return (
    <>
      <button
        type="button"
        className="notification-bell"
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={drawerOpen}
        title={label}
        onClick={openDrawer}
      >
        <span aria-hidden="true">🔔</span>
        {count > 0 && (
          <span className="notification-bell__count" data-testid="unread-count">
            {count}
          </span>
        )}
      </button>

      {drawerOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/20 flex justify-end"
          onClick={closeDrawer}
          data-testid="notification-drawer-overlay"
        >
          <aside
            role="dialog"
            aria-label="Notifications"
            data-testid="notification-drawer"
            className="notification-drawer glass rounded-2xl shadow-panel w-full max-w-sm h-full sm:h-auto sm:my-4 sm:mr-4 p-4 overflow-y-auto transition-all duration-150 ease-out animate-slideDown"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-base font-semibold text-ink-primary">Notifications</h2>
              <button
                type="button"
                onClick={closeDrawer}
                aria-label="Close notifications"
                className="px-2 py-1 rounded-lg text-ink-secondary hover:bg-gray-50 transition-colors duration-150"
              >
                ✕
              </button>
            </div>

            {notificationError && (
              <p role="alert" className="text-sm text-status-Rejected-text">
                {notificationError}
              </p>
            )}

            {loadingNotifications ? (
              <p className="text-sm text-ink-muted">Loading…</p>
            ) : notifications.length === 0 && !notificationError ? (
              <p className="text-sm text-ink-muted">You have no notifications yet.</p>
            ) : (
              <ul className="space-y-2">
                {notifications.map((notification) => (
                  <li
                    key={notification.id}
                    className={cn(
                      'rounded-xl px-3 py-2',
                      notification.is_read ? 'bg-white/50' : 'bg-brand-light'
                    )}
                  >
                    <p className="text-sm font-medium text-ink-primary">{notification.title}</p>
                    {notification.body && (
                      <p className="text-xs text-ink-secondary mt-0.5">{notification.body}</p>
                    )}
                  </li>
                ))}
              </ul>
            )}

            <div className="mt-4">
              <Link
                to="/notifications"
                onClick={closeDrawer}
                className="text-sm font-medium text-brand hover:text-brand-hover"
              >
                View all notifications
              </Link>
            </div>
          </aside>
        </div>
      )}
    </>
  );
}
