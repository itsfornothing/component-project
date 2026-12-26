import React, { useCallback, useEffect, useState } from 'react';
import { BellIcon } from '@heroicons/react/24/outline';
import api from '../services/api.js';
import { apiErrorMessage } from '../utils/apiError.js';
import { NOTIFICATIONS_UPDATED_EVENT } from '../components/NotificationBell.jsx';
import PageHeader from '../components/ui/PageHeader.jsx';
import Card from '../components/ui/Card.jsx';
import Button from '../components/ui/Button.jsx';
import EmptyState from '../components/ui/EmptyState.jsx';
import ErrorState from '../components/ui/ErrorState.jsx';
import { SkeletonList } from '../components/ui/Skeleton.jsx';

const LIMIT = 20;

export default function NotificationsPage() {
  const [notifications, setNotifications] = useState([]);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [markingId, setMarkingId] = useState(null);

  const loadNotifications = useCallback((targetPage) => {
    setLoading(true);
    setError(null);
    api
      .get('/api/notifications', { params: { page: targetPage, limit: LIMIT } })
      .then((res) => {
        const data = res.data;
        const list = Array.isArray(data) ? data : (data.notifications ?? []);
        setNotifications(list);
      })
      .catch((err) => setError(apiErrorMessage(err, 'Failed to load notifications.')))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    loadNotifications(page);
  }, [loadNotifications, page]);

  async function markAsRead(notification) {
    if (notification.is_read || markingId) return;
    setError(null);
    setMarkingId(notification.id);
    try {
      await api.patch(`/api/notifications/${notification.id}/read`);
      setNotifications((prev) =>
        prev.map((item) => (item.id === notification.id ? { ...item, is_read: true } : item))
      );
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event(NOTIFICATIONS_UPDATED_EVENT));
      }
    } catch (err) {
      setError(apiErrorMessage(err, 'Failed to mark notification as read.'));
    } finally {
      setMarkingId(null);
    }
  }

  return (
    <div className="mx-auto w-full max-w-3xl">
      <PageHeader
        title="Notifications"
        description="Updates about your reports and assignments appear here."
      />

      {error && (
        <ErrorState
          title="Couldn’t update notifications"
          message={error}
          onRetry={() => loadNotifications(page)}
          className="mb-5"
        />
      )}

      {loading ? (
        <SkeletonList rows={3} label="Loading notifications…" />
      ) : notifications.length === 0 && !error ? (
        <EmptyState
          icon={BellIcon}
          title="No notifications yet"
          description="When a report you follow changes status or gets assigned, an update will appear here."
        />
      ) : notifications.length > 0 ? (
        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {notifications.map((notification) => (
            <li key={notification.id}>
              <Card
                as="button"
                type="button"
                onClick={() => markAsRead(notification)}
                aria-label={`${notification.title}${notification.is_read ? '' : ' (mark as read)'}`}
                className={`w-full cursor-pointer p-4 text-left transition-colors duration-150 hover:border-brand/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 ${
                  notification.is_read ? '' : 'border-brand/30 bg-brand-light/40'
                }`}
              >
                <span className="flex flex-wrap items-center gap-2">
                  <strong className="text-sm font-semibold text-ink">{notification.title}</strong>
                  {!notification.is_read && (
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-brand">
                      <span
                        className="h-2 w-2 rounded-full bg-attention"
                        aria-hidden="true"
                      />
                      Unread
                    </span>
                  )}
                </span>
                {notification.body && (
                  <span className="mt-1 block text-sm text-ink-secondary">
                    {notification.body}
                  </span>
                )}
                {notification.created_at && (
                  <span className="mt-2 block text-xs text-ink-secondary">
                    {new Date(notification.created_at).toLocaleString()}
                  </span>
                )}
              </Card>
            </li>
          ))}
        </ul>
      ) : null}

      {!loading && !error && notifications.length > 0 && (
        <nav aria-label="Notification pages" className="mt-6 flex items-center justify-center gap-3">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setPage((current) => Math.max(1, current - 1))}
            disabled={page === 1}
          >
            Previous
          </Button>
          <span className="text-sm text-ink-secondary">Page {page}</span>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setPage((current) => current + 1)}
            disabled={notifications.length < LIMIT}
          >
            Next
          </Button>
        </nav>
      )}
    </div>
  );
}
