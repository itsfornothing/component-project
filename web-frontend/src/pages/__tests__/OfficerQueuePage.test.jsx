import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import OfficerQueuePage from '../OfficerQueuePage.jsx';

vi.mock('../../services/api.js', () => ({
  default: {
    get: vi.fn(),
    interceptors: {
      request: { use: vi.fn() },
      response: { use: vi.fn() },
    },
  },
}));

import api from '../../services/api.js';

const sampleQueue = [
  {
    assignment_id: 'a1',
    report_id: 'r1',
    category: 'Road Damage',
    status: 'InProgress',
    assigned_at: '2024-01-16T09:00:00Z',
  },
  {
    assignment_id: 'a2',
    report_id: 'r2',
    category: 'Drainage',
    status: 'Assigned',
    assigned_at: '2024-01-15T09:00:00Z',
  },
];

describe('OfficerQueuePage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('loads the paginated officer queue and renders report links with status labels', async () => {
    api.get.mockResolvedValueOnce({
      data: { queue: sampleQueue, total: 2, page: 1, limit: 20 },
    });
    render(
      <MemoryRouter>
        <OfficerQueuePage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith('/api/workflow/queue', {
        params: { page: 1, limit: 20 },
      });
    });
    expect(await screen.findByText('Report r1')).toBeInTheDocument();
    expect(screen.getByText('Report r2')).toBeInTheDocument();
    expect(screen.getByText('In Progress')).toBeInTheDocument();
    expect(screen.getByText('Assigned')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Report r1' })).toHaveAttribute('href', '/reports/r1');
  });

  it('requests the next page when Next is clicked', async () => {
    api.get
      .mockResolvedValueOnce({ data: { queue: sampleQueue, total: 25, page: 1, limit: 20 } })
      .mockResolvedValueOnce({ data: { queue: [], total: 25, page: 2, limit: 20 } });
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <OfficerQueuePage />
      </MemoryRouter>
    );

    await screen.findByText('Report r1');
    expect(screen.getByText('Page 1 of 2')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => {
      expect(api.get).toHaveBeenLastCalledWith('/api/workflow/queue', {
        params: { page: 2, limit: 20 },
      });
    });
  });

  it('shows an error when the queue fails to load', async () => {
    api.get.mockRejectedValueOnce({
      response: { data: { error: { message: 'Queue unavailable' } } },
    });
    render(
      <MemoryRouter>
        <OfficerQueuePage />
      </MemoryRouter>
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('Queue unavailable');
  });
});
