import React, { useCallback, useEffect, useState } from 'react';
import api from '../services/api.js';
import { NOTIFICATIONS_UPDATED_EVENT } from '../components/NotificationBell.jsx';

// FR-NOT-06: list the caller's notifications and mark them read on click.
const LIMIT = 10;

function formatTimestamp(value) {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString();
}

export default function NotificationsPage() {
  const [notifications, setNotifications] = useState([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [markingId, setMarkingId] = useState(null);

  const loadNotifications = useCallback((targetPage) => {
    setLoading(true);
    setError(null);
    api
      .get('/api/notifications', { params: { page: targetPage, limit: LIMIT } })
      .then((res) => {
        const data = res?.data;
        const list = Array.isArray(data) ? data : data?.notifications ?? [];
        setNotifications(list);
        // The service may return a total; otherwise fall back to a full-page check.
        const total = data && !Array.isArray(data) ? data.total : undefined;
        setHasMore(
          total !== undefined ? targetPage * LIMIT < total : list.length === LIMIT
        );
      })
      .catch(() => setError('Failed to load notifications.'))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    loadNotifications(page);
  }, [page, loadNotifications]);

  async function handleMarkRead(notification) {
    if (notification.is_read || markingId) return;

    setMarkingId(notification.id);
    try {
      await api.patch(`/api/notifications/${notification.id}/read`);
      setNotifications((prev) =>
        prev.map((item) =>
          item.id === notification.id ? { ...item, is_read: true } : item
        )
      );
      // Let the header bell refresh its unread count immediately.
      window.dispatchEvent(new Event(NOTIFICATIONS_UPDATED_EVENT));
    } catch {
      setError('Failed to mark notification as read.');
    } finally {
      setMarkingId(null);
    }
  }

  return (
    <div className="notifications-page mx-auto max-w-3xl px-4 py-6">
      <div className="mb-4">
        <h1 className="text-2xl font-semibold text-ink-primary">Notifications</h1>
        <p className="mt-1 text-sm text-ink-secondary">
          Updates about your reports and assignments.
        </p>
      </div>

      {error && (
        <p
          role="alert"
          className="mb-4 rounded-xl bg-status-Rejected-bg px-4 py-2 text-sm text-status-Rejected-text"
        >
          {error}
        </p>
      )}

      {loading ? (
        <p className="text-sm text-ink-secondary">Loading…</p>
      ) : notifications.length === 0 ? (
        <div className="bg-surface-frosted glass rounded-2xl px-5 py-6 shadow-card">
          <p className="text-sm text-ink-secondary">No notifications yet.</p>
        </div>
      ) : (
        <ul className="notifications-list flex flex-col gap-3">
          {notifications.map((notification) => (
            <li key={notification.id}>
              <button
                type="button"
                className={`notification-item flex w-full flex-col items-start gap-1 rounded-2xl px-5 py-4 text-left shadow-card transition-shadow duration-150 hover:shadow-panel ${
                  notification.is_read
                    ? 'is-read bg-surface-frosted glass'
                    : 'is-unread bg-brand-light'
                }`}
                onClick={() => handleMarkRead(notification)}
                disabled={notification.is_read || markingId === notification.id}
                aria-label={
                  notification.is_read
                    ? `${notification.title} (read)`
                    : `Mark ${notification.title} as read`
                }
              >
                <span className="flex items-center gap-2">
                  {!notification.is_read && (
                    <span
                      className="notification-item__dot inline-block h-2 w-2 rounded-full bg-brand"
                      aria-hidden="true"
                    />
                  )}
                  <span className="notification-item__title text-sm font-semibold text-ink-primary">
                    {notification.title}
                  </span>
                </span>
                {notification.body && (
                  <span className="notification-item__body text-sm text-ink-secondary">
                    {notification.body}
                  </span>
                )}
                <time
                  className="notification-item__time text-xs text-ink-muted"
                  dateTime={notification.created_at}
                >
                  {formatTimestamp(notification.created_at)}
                </time>
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="notifications-pagination mt-6 flex items-center justify-center gap-3">
        <button
          type="button"
          className="rounded-lg border border-gray-200 px-3 py-1.5 text-sm text-ink-primary disabled:opacity-50"
          onClick={() => setPage((current) => Math.max(1, current - 1))}
          disabled={page === 1 || loading}
        >
          Previous
        </button>
        <span className="text-sm text-ink-secondary">Page {page}</span>
        <button
          type="button"
          className="rounded-lg border border-gray-200 px-3 py-1.5 text-sm text-ink-primary disabled:opacity-50"
          onClick={() => setPage((current) => current + 1)}
          disabled={!hasMore || loading}
        >
          Next
        </button>
      </div>
    </div>
  );
}
