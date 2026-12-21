import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../services/api.js';
import { useAuth } from '../context/AuthContext.jsx';

// FR-UI-05 / Req 22.1-22.2: unread badge polled every 30 seconds while logged in.
export const UNREAD_POLL_INTERVAL_MS = 30_000;
export const NOTIFICATIONS_UPDATED_EVENT = 'civiclink:notifications-updated';

const DRAWER_LIMIT = 10;

function formatTimestamp(value) {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString();
}

export default function NotificationBell() {
  const { isAuthenticated } = useAuth();
  const [count, setCount] = useState(0);
  const [isOpen, setIsOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const drawerRef = useRef(null);

  const refreshCount = useCallback(() => {
    return api
      .get('/api/notifications/unread-count')
      .then((res) => {
        const value = res?.data?.count ?? 0;
        setCount(Number(value) || 0);
      })
      .catch(() => {
        // Keep the last known count when a poll fails.
      });
  }, []);

  useEffect(() => {
    if (!isAuthenticated) {
      setCount(0);
      return undefined;
    }

    refreshCount();
    const intervalId = setInterval(refreshCount, UNREAD_POLL_INTERVAL_MS);
    window.addEventListener(NOTIFICATIONS_UPDATED_EVENT, refreshCount);

    return () => {
      clearInterval(intervalId);
      window.removeEventListener(NOTIFICATIONS_UPDATED_EVENT, refreshCount);
    };
  }, [isAuthenticated, refreshCount]);

  const loadNotifications = useCallback(() => {
    setLoading(true);
    setError(null);
    api
      .get('/api/notifications', { params: { page: 1, limit: DRAWER_LIMIT } })
      .then((res) => {
        const data = res?.data;
        const list = Array.isArray(data) ? data : data?.notifications ?? [];
        setNotifications(list);
      })
      .catch(() => setError('Failed to load notifications.'))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!isOpen) return undefined;

    loadNotifications();

    const handleOutsideClick = (event) => {
      if (drawerRef.current && !drawerRef.current.contains(event.target)) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') setIsOpen(false);
    };

    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, loadNotifications]);

  return (
    <div className="notification-bell relative" ref={drawerRef}>
      <button
        type="button"
        className="notification-bell__trigger relative inline-flex items-center justify-center rounded-full p-2 text-ink-primary hover:bg-gray-50 transition-colors duration-150"
        aria-label="Notifications"
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        onClick={() => setIsOpen((open) => !open)}
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          className="h-5 w-5"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M14.857 17.082a23.848 23.848 0 0 0 5.454-1.31A8.967 8.967 0 0 1 18 9.75V9a6 6 0 0 0-12 0v.75a8.967 8.967 0 0 1-2.312 6.022c1.733.64 3.56 1.085 5.455 1.31m5.714 0a24.255 24.255 0 0 1-5.714 0m5.714 0a3 3 0 1 1-5.714 0"
          />
        </svg>
        {count > 0 && (
          <span
            className="notification-bell__count absolute -right-1 -top-1 inline-flex min-w-[1.1rem] items-center justify-center rounded-full bg-status-Rejected-dot px-1 text-[0.65rem] font-semibold leading-4 text-white"
            data-testid="unread-count"
          >
            {count}
          </span>
        )}
      </button>

      {isOpen && (
        <div
          className="notification-bell__drawer glass absolute right-0 z-50 mt-2 w-80 rounded-2xl shadow-panel transition-all duration-150 ease-out"
          role="dialog"
          aria-label="Notifications"
        >
          <div className="flex items-center justify-between px-4 pb-2 pt-3">
            <h2 className="text-sm font-semibold text-ink-primary">Notifications</h2>
            <Link
              to="/notifications"
              className="text-xs font-medium text-brand hover:text-brand-hover"
              onClick={() => setIsOpen(false)}
            >
              View all
            </Link>
          </div>

          {error && (
            <p role="alert" className="px-4 py-2 text-sm text-status-Rejected-text">
              {error}
            </p>
          )}

          {loading ? (
            <p className="px-4 py-3 text-sm text-ink-secondary">Loading…</p>
          ) : notifications.length === 0 ? (
            <p className="px-4 py-3 text-sm text-ink-secondary">No notifications yet.</p>
          ) : (
            <ul className="max-h-80 overflow-y-auto px-2 pb-2">
              {notifications.map((notification) => (
                <li
                  key={notification.id}
                  className={`notification-bell__item rounded-lg px-2 py-2 ${
                    notification.is_read
                      ? 'is-read text-ink-secondary'
                      : 'is-unread bg-brand-light text-ink-primary'
                  }`}
                >
                  <p className="text-sm font-medium">{notification.title}</p>
                  {notification.body && (
                    <p className="mt-0.5 text-xs text-ink-secondary">{notification.body}</p>
                  )}
                  <time
                    className="mt-1 block text-[0.7rem] text-ink-muted"
                    dateTime={notification.created_at}
                  >
                    {formatTimestamp(notification.created_at)}
                  </time>
                </li>
              ))}
            </ul>
          )}

          <div className="border-t border-white/40 px-4 py-2">
            <Link
              to="/notifications"
              className="text-xs font-medium text-brand hover:text-brand-hover"
              onClick={() => setIsOpen(false)}
            >
              Open notifications page
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
