import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import AdminReportsPage from '../AdminReportsPage.jsx';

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

const reports = [
  {
    id: 'r-1',
    title: 'Overflowing bin on Market Street',
    category: 'Waste Collection',
    status: 'Submitted',
    created_at: '2024-02-01T10:00:00Z',
  },
  {
    id: 'r-2',
    title: 'Pothole near the library',
    category: 'Road Damage',
    status: 'Assigned',
    created_at: '2024-02-02T10:00:00Z',
  },
];

function renderPage() {
  return render(
    <MemoryRouter>
      <AdminReportsPage />
    </MemoryRouter>
  );
}

describe('AdminReportsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('loads all reports from GET /api/reports for the admin home', async () => {
    api.get.mockResolvedValueOnce({ data: { data: reports, total: 2, page: 1, limit: 20 } });

    renderPage();

    expect(await screen.findByText('Overflowing bin on Market Street')).toBeInTheDocument();
    expect(screen.getByText('Pothole near the library')).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith('/api/reports', {
      params: { page: 1, limit: 20 },
    });

    const assignLink = screen.getByRole('link', {
      name: /assign report: overflowing bin/i,
    });
    expect(assignLink).toHaveAttribute('href', '/admin/assign/r-1');
  });

  it('reloads with the chosen status filter and resets to page 1', async () => {
    const user = userEvent.setup();
    api.get.mockResolvedValue({ data: { data: reports, total: 2, page: 1, limit: 20 } });

    renderPage();
    await screen.findByText('Overflowing bin on Market Street');

    await user.selectOptions(screen.getByLabelText('Filter by status'), 'Submitted');

    await waitFor(() => {
      expect(api.get).toHaveBeenLastCalledWith('/api/reports', {
        params: { page: 1, limit: 20, status: 'Submitted' },
      });
    });
  });

  it('shows an error state with Retry when reports fail to load', async () => {
    const user = userEvent.setup();
    api.get
      .mockRejectedValueOnce(new Error('network down'))
      .mockResolvedValueOnce({ data: { data: reports, total: 2, page: 1, limit: 20 } });

    renderPage();

    expect(await screen.findByRole('alert')).toHaveTextContent(/couldn’t load reports/i);
    await user.click(screen.getByRole('button', { name: 'Retry' }));

    expect(await screen.findByText('Overflowing bin on Market Street')).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledTimes(2);
  });

  it('shows an empty state that explains what happens next', async () => {
    api.get.mockResolvedValueOnce({ data: { data: [], total: 0, page: 1, limit: 20 } });

    renderPage();

    expect(await screen.findByText('No reports yet')).toBeInTheDocument();
    expect(screen.getByText(/new citizen reports will appear here/i)).toBeInTheDocument();
  });
});
