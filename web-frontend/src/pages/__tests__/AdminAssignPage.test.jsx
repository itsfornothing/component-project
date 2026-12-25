import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import AdminAssignPage from '../AdminAssignPage.jsx';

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

import api from '../../services/api.js';

const report = {
  id: 'report-1',
  title: 'Broken pavement',
  category: 'Road Damage',
  status: 'Submitted',
  department_id: null,
};

const departments = [
  { id: 'dept-1', name: 'Roads' },
  { id: 'dept-2', name: 'Water' },
];

const officers = [
  { user_id: 'officer-1', full_name: 'Officer One', email: 'o1@example.com' },
  { user_id: 'officer-2', full_name: 'Officer Two', email: 'o2@example.com' },
];

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/admin/assign/report-1']}>
      <Routes>
        <Route path="/admin/assign/:id" element={<AdminAssignPage />} />
        <Route path="/reports/:id" element={<div>Report detail page</div>} />
      </Routes>
    </MemoryRouter>
  );
}

function mockLoad() {
  api.get.mockImplementation((url) => {
    if (url === '/api/reports/report-1') return Promise.resolve({ data: report });
    if (url === '/api/departments') return Promise.resolve({ data: { departments } });
    if (url === '/api/users') return Promise.resolve({ data: { users: officers } });
    return Promise.reject(new Error(`Unexpected GET ${url}`));
  });
}

describe('AdminAssignPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockLoad();
  });

  it('populates the officer dropdown for the selected department', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText(/Broken pavement/);

    // "Officer details" accordion is rendered collapsed by default.
    const officerDetailsSummary = screen.getByText('Officer details');
    expect(officerDetailsSummary.closest('details')).not.toHaveAttribute('open');
    expect(screen.getByText('Submitted').closest('span')).toHaveClass('inline-flex');

    await user.selectOptions(screen.getByLabelText('Department'), 'dept-1');

    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith('/api/users', {
        params: { role: 'officer', departmentId: 'dept-1', page: 1, limit: 100 },
      });
    });
    expect(
      await screen.findByRole('option', { name: 'Officer One (o1@example.com)' })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('option', { name: 'Officer Two (o2@example.com)' })
    ).toBeInTheDocument();
  });

  it('posts the assignment and redirects to the report detail page', async () => {
    api.post.mockResolvedValueOnce({ data: { id: 'assignment-1' } });
    const user = userEvent.setup();
    renderPage();
    await screen.findByText(/Broken pavement/);

    await user.selectOptions(screen.getByLabelText('Department'), 'dept-1');
    await screen.findByRole('option', { name: 'Officer One (o1@example.com)' });
    await user.selectOptions(screen.getByLabelText('Officer'), 'officer-1');
    await user.click(screen.getByRole('button', { name: 'Assign' }));

    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith('/api/workflow/reports/report-1/assign', {
        departmentId: 'dept-1',
        officerId: 'officer-1',
      });
    });
    expect(await screen.findByText('Report detail page')).toBeInTheDocument();
  });

  it('shows a 409 conflict message when assignment fails', async () => {
    api.post.mockRejectedValueOnce({
      response: { status: 409, data: { error: { message: 'Report already resolved' } } },
    });
    const user = userEvent.setup();
    renderPage();
    await screen.findByText(/Broken pavement/);
    await user.selectOptions(screen.getByLabelText('Department'), 'dept-1');
    await user.click(screen.getByRole('button', { name: 'Assign' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Report already resolved');
  });

  it('shows a 422 validation message when assignment fails', async () => {
    api.post.mockRejectedValueOnce({
      response: { status: 422, data: { error: { message: 'Invalid officer for department' } } },
    });
    const user = userEvent.setup();
    renderPage();
    await screen.findByText(/Broken pavement/);
    await user.selectOptions(screen.getByLabelText('Department'), 'dept-1');
    await user.click(screen.getByRole('button', { name: 'Assign' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid officer for department');
  });
});
