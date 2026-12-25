import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import NotificationsPage from '../NotificationsPage.jsx';

vi.mock('../../services/api.js', () => ({
  default: {
    get: vi.fn(),
    patch: vi.fn(),
    interceptors: {
      request: { use: vi.fn() },
      response: { use: vi.fn() },
    },
  },
}));

import api from '../../services/api.js';

const notifications = [
  {
    id: 'n1',
    title: 'Report submitted',
    body: 'We received your report.',
    is_read: false,
    created_at: '2024-01-15T10:00:00Z',
  },
  {
    id: 'n2',
    title: 'Report resolved',
    body: 'Your report was resolved.',
    is_read: true,
    created_at: '2024-01-14T10:00:00Z',
  },
];

describe('NotificationsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.get.mockResolvedValue({ data: { notifications } });
  });

  it('loads notifications and renders them', async () => {
    render(<NotificationsPage />);
    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith('/api/notifications', {
        params: { page: 1, limit: 20 },
      });
    });
    expect(await screen.findByText('Report submitted')).toBeInTheDocument();
    expect(screen.getByText('Report resolved')).toBeInTheDocument();
  });

  it('marks an unread notification as read when clicked', async () => {
    api.patch.mockResolvedValueOnce({ data: { success: true } });
    const user = userEvent.setup();
    render(<NotificationsPage />);
    await screen.findByText('Report submitted');

    await user.click(screen.getByRole('button', { name: /Report submitted/ }));

    await waitFor(() => {
      expect(api.patch).toHaveBeenCalledWith('/api/notifications/n1/read');
    });
    expect(await screen.findByRole('button', { name: 'Report submitted' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /mark as read/i })).not.toBeInTheDocument();
  });

  it('does not PATCH an already-read notification', async () => {
    const user = userEvent.setup();
    render(<NotificationsPage />);
    await screen.findByText('Report resolved');
    await user.click(screen.getByRole('button', { name: 'Report resolved' }));
    expect(api.patch).not.toHaveBeenCalled();
  });

  it('shows an error message when loading fails', async () => {
    api.get.mockRejectedValueOnce({ response: { data: { error: { message: 'Down' } } } });
    render(<NotificationsPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Down');
  });
});
