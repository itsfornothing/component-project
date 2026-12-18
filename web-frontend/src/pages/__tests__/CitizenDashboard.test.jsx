/**
 * CitizenDashboard component tests
 * Validates: Requirements 21.1 (paginated report list with status badges)
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import AuthContext from '../../context/AuthContext.jsx';
import CitizenDashboard from '../CitizenDashboard.jsx';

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

const mockAuthValue = {
  isAuthenticated: true,
  user: { sub: 'user-1', role: 'citizen' },
  token: 'fake-token',
  login: vi.fn(),
  logout: vi.fn(),
};

function renderDashboard() {
  render(
    <AuthContext.Provider value={mockAuthValue}>
      <MemoryRouter>
        <CitizenDashboard />
      </MemoryRouter>
    </AuthContext.Provider>
  );
}

const sampleReports = [
  {
    id: 'r1',
    title: 'Broken streetlight',
    category: 'Streetlight',
    status: 'Submitted',
    created_at: '2024-01-15T10:00:00Z',
  },
  {
    id: 'r2',
    title: 'Pothole on Main St',
    category: 'Road Damage',
    status: 'InProgress',
    created_at: '2024-01-10T08:00:00Z',
  },
  {
    id: 'r3',
    title: 'Missed rubbish',
    category: 'Waste Collection',
    status: 'Resolved',
    created_at: '2024-01-05T12:00:00Z',
  },
];

describe('CitizenDashboard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('calls GET /api/reports on mount', async () => {
    api.get.mockResolvedValueOnce({ data: [] });
    renderDashboard();
    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith(
        '/api/reports',
        expect.objectContaining({ params: expect.objectContaining({ page: 1 }) })
      );
    });
  });

  it('renders a list of reports returned by the API', async () => {
    api.get.mockResolvedValueOnce({ data: sampleReports });
    renderDashboard();
    await waitFor(() => {
      expect(screen.getByText('Broken streetlight')).toBeInTheDocument();
      expect(screen.getByText('Pothole on Main St')).toBeInTheDocument();
      expect(screen.getByText('Missed rubbish')).toBeInTheDocument();
    });
  });

  it('displays status badges using statusLabel (InProgress → "In Progress")', async () => {
    api.get.mockResolvedValueOnce({ data: sampleReports });
    renderDashboard();
    await waitFor(() => {
      expect(screen.getByText('In Progress')).toBeInTheDocument();
      expect(screen.getByText('Submitted')).toBeInTheDocument();
      expect(screen.getByText('Resolved')).toBeInTheDocument();
    });
  });

  it('shows an empty-state message when there are no reports', async () => {
    api.get.mockResolvedValueOnce({ data: [] });
    renderDashboard();
    await waitFor(() => {
      expect(screen.getByText(/no reports yet/i)).toBeInTheDocument();
    });
  });

  it('shows an error message when the API call fails', async () => {
    api.get.mockRejectedValueOnce(new Error('Network error'));
    renderDashboard();
    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument();
    });
  });

  it('renders a link to submit a new report', async () => {
    api.get.mockResolvedValueOnce({ data: [] });
    renderDashboard();
    await waitFor(() => {
      expect(screen.getByRole('link', { name: /new report/i })).toBeInTheDocument();
    });
  });

  it('renders report links pointing to /reports/:id', async () => {
    api.get.mockResolvedValueOnce({ data: sampleReports });
    renderDashboard();
    await waitFor(() => {
      const link = screen.getByRole('link', { name: 'Broken streetlight' });
      expect(link).toHaveAttribute('href', '/reports/r1');
    });
  });

  it('advances to page 2 when Next is clicked and there are exactly limit results', async () => {
    // First call returns 20 items (full page → hasMore = true)
    const fullPage = Array.from({ length: 20 }, (_, i) => ({
      id: `r${i}`,
      title: `Report ${i}`,
      category: 'Other',
      status: 'Submitted',
      created_at: new Date().toISOString(),
    }));
    api.get.mockResolvedValueOnce({ data: fullPage });
    // Second call returns fewer (page 2)
    api.get.mockResolvedValueOnce({ data: [fullPage[0]] });

    renderDashboard();

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /next/i })).not.toBeDisabled();
    });

    await userEvent.click(screen.getByRole('button', { name: /next/i }));

    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith(
        '/api/reports',
        expect.objectContaining({ params: expect.objectContaining({ page: 2 }) })
      );
    });
  });

  it('also handles API response wrapped in { reports: [] }', async () => {
    api.get.mockResolvedValueOnce({ data: { reports: sampleReports } });
    renderDashboard();
    await waitFor(() => {
      expect(screen.getByText('Broken streetlight')).toBeInTheDocument();
    });
  });
});
