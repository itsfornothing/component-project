import React, { useCallback, useEffect, useState } from 'react';
import api from '../services/api.js';
import { apiErrorMessage } from '../utils/apiError.js';
import { NOTIFICATIONS_UPDATED_EVENT } from '../components/NotificationBell.jsx';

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
    <div className="page-container notifications-page">
      <h1>Notifications</h1>

      {error && (
        <p role="alert" className="error-text">
          {error}
        </p>
      )}

      {loading ? (
        <p>Loading…</p>
      ) : notifications.length === 0 ? (
        <p className="muted-text">You have no notifications yet.</p>
      ) : (
        <ul className="notification-list">
          {notifications.map((notification) => (
            <li key={notification.id}>
              <button
                type="button"
                className={`notification-item${notification.is_read ? ' is-read' : ' is-unread'}`}
                onClick={() => markAsRead(notification)}
                aria-label={`${notification.title}${notification.is_read ? '' : ' (mark as read)'}`}
              >
                <span className="notification-item__header">
                  <strong>{notification.title}</strong>
                  {!notification.is_read && (
                    <span className="notification-item__unread-dot" aria-hidden="true" />
                  )}
                </span>
                <span className="notification-item__body">{notification.body}</span>
                <span className="notification-item__time">
                  {notification.created_at
                    ? new Date(notification.created_at).toLocaleString()
                    : ''}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {!loading && (notifications.length > 0 || page > 1) && (
        <div className="pagination">
          <button
            type="button"
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            disabled={page === 1}
          >
            Previous
          </button>
          <span>Page {page}</span>
          <button
            type="button"
            onClick={() => setPage((p) => p + 1)}
            disabled={notifications.length < LIMIT}
          >
            Next
          </button>
        </div>
      )}
    </div>
  );
}
