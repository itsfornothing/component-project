import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import NotificationsPage from '../pages/NotificationsPage.jsx';
import { NOTIFICATIONS_UPDATED_EVENT } from '../components/NotificationBell.jsx';
import api from '../services/api.js';

vi.mock('../services/api.js', () => ({
  default: { get: vi.fn(), patch: vi.fn(), post: vi.fn() },
}));

const NOTIFICATIONS = [
  {
    id: 'n-1',
    type: 'report.submitted',
    title: 'Report submitted',
    body: 'We received your report.',
    report_id: 'r-1',
    is_read: false,
    created_at: '2026-01-15T10:00:00.000Z',
  },
  {
    id: 'n-2',
    type: 'report.status_changed',
    title: 'Report resolved',
    body: 'Your report was resolved.',
    report_id: 'r-2',
    is_read: true,
    created_at: '2026-01-14T09:00:00.000Z',
  },
];

describe('NotificationsPage (FR-NOT-06)', () => {
  beforeEach(() => {
    api.get.mockReset();
    api.patch.mockReset();
    api.get.mockResolvedValue({ data: { notifications: NOTIFICATIONS } });
    api.patch.mockResolvedValue({ data: { success: true } });
  });

  it('loads and renders notifications', async () => {
    render(<NotificationsPage />);

    expect(await screen.findByText('Report submitted')).toBeInTheDocument();
    expect(screen.getByText('Report resolved')).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith('/api/notifications', {
      params: { page: 1, limit: 10 },
    });
  });

  it('marks unread notification as read when clicked', async () => {
    const listener = vi.fn();
    window.addEventListener(NOTIFICATIONS_UPDATED_EVENT, listener);

    render(<NotificationsPage />);
    const title = await screen.findByText('Report submitted');
    fireEvent.click(title.closest('button'));

    await waitFor(() => {
      expect(api.patch).toHaveBeenCalledWith('/api/notifications/n-1/read');
    });
    expect(listener).toHaveBeenCalledTimes(1);
    await waitFor(() => {
      expect(title.closest('button')).toHaveClass('is-read');
    });

    window.removeEventListener(NOTIFICATIONS_UPDATED_EVENT, listener);
  });

  it('does not PATCH already-read notifications', async () => {
    render(<NotificationsPage />);
    const title = await screen.findByText('Report resolved');

    fireEvent.click(title.closest('button'));
    await waitFor(() => {
      expect(title.closest('button')).toBeDisabled();
    });

    expect(api.patch).not.toHaveBeenCalled();
  });

  it('shows error message when loading fails', async () => {
    api.get.mockRejectedValueOnce(new Error('network down'));

    render(<NotificationsPage />);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/failed to load notifications/i);
  });
});
