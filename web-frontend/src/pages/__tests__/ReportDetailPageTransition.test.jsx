import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import AuthContext from '../../context/AuthContext.jsx';
import ReportDetailPage from '../ReportDetailPage.jsx';

vi.mock('../../services/api.js', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    interceptors: {
      request: { use: vi.fn() },
      response: { use: vi.fn() },
    },
  },
}));

vi.mock('../../hooks/useAuthedImage.js', () => ({
  default: () => ({ src: null, loading: false, error: null }),
  useAuthedImage: () => ({ src: null, loading: false, error: null }),
}));

import api from '../../services/api.js';

function reportWithStatus(status) {
  return {
    id: 'report-123',
    title: 'Pothole',
    description: 'Deep pothole in the road',
    category: 'Road Damage',
    status,
    created_at: '2024-01-15T10:00:00Z',
  };
}

function renderDetail(role = 'officer', status = 'Submitted') {
  const auth = {
    isAuthenticated: true,
    user: { sub: 'user-1', role, departmentId: 'dept-1' },
    token: 'fake-token',
    login: vi.fn(),
    logout: vi.fn(),
  };
  api.get.mockImplementation((url) => {
    if (url === '/api/reports/report-123')
      return Promise.resolve({ data: reportWithStatus(status) });
    if (url === '/api/workflow/reports/report-123/history') return Promise.resolve({ data: [] });
    return Promise.reject(new Error(`Unexpected GET ${url}`));
  });
  return render(
    <AuthContext.Provider value={auth}>
      <MemoryRouter initialEntries={['/reports/report-123']}>
        <Routes>
          <Route path="/reports/:id" element={<ReportDetailPage />} />
          <Route path="/admin/assign/:id" element={<div>Assign Page</div>} />
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider>
  );
}

describe('ReportDetailPage status transitions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('offers only transitions valid from the current status', async () => {
    renderDetail('officer', 'Assigned');
    await screen.findByText('Pothole');

    const select = screen.getByLabelText('New status');
    const optionLabels = Array.from(select.querySelectorAll('option')).map((o) => o.textContent);
    expect(optionLabels).toEqual(['In Progress', 'Rejected']);
    expect(screen.queryByRole('option', { name: 'Resolved' })).not.toBeInTheDocument();
  });

  it('offers terminal statuses no transitions', async () => {
    renderDetail('officer', 'Resolved');
    await screen.findByText('Pothole');
    expect(screen.queryByLabelText('New status')).not.toBeInTheDocument();
    expect(screen.getByText(/no further transitions/i)).toBeInTheDocument();
  });

  it('blocks an empty note when resolving a report', async () => {
    renderDetail('officer', 'InProgress');
    const user = userEvent.setup();
    await screen.findByText('Pothole');

    await user.selectOptions(screen.getByLabelText('New status'), 'Resolved');
    await user.click(screen.getByRole('button', { name: 'Mark Resolved' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/note is required/i);
    expect(api.post).not.toHaveBeenCalled();
  });

  it('submits a valid transition with a note and refreshes the report', async () => {
    api.post.mockResolvedValueOnce({ data: { id: 'history-1' } });
    renderDetail('officer', 'InProgress');
    const user = userEvent.setup();
    await screen.findByText('Pothole');

    await user.selectOptions(screen.getByLabelText('New status'), 'Resolved');
    await user.type(screen.getByLabelText(/Transition note/), 'Fixed the pothole');
    await user.click(screen.getByRole('button', { name: 'Mark Resolved' }));

    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith('/api/workflow/reports/report-123/status', {
        toStatus: 'Resolved',
        note: 'Fixed the pothole',
      });
    });
  });

  it('shows admins an Assign link to the admin assign page', async () => {
    renderDetail('admin', 'Submitted');
    await screen.findByText('Pothole');
    expect(screen.getByRole('link', { name: 'Assign' })).toHaveAttribute(
      'href',
      '/admin/assign/report-123'
    );
  });

  it('does not show the transition form or Assign link to citizens', async () => {
    renderDetail('citizen', 'Submitted');
    await screen.findByText('Pothole');
    expect(screen.queryByLabelText('New status')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Assign' })).not.toBeInTheDocument();
  });
});
