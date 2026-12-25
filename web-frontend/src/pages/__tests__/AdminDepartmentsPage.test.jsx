import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AdminDepartmentsPage from '../AdminDepartmentsPage.jsx';

vi.mock('../../services/api.js', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
    interceptors: {
      request: { use: vi.fn() },
      response: { use: vi.fn() },
    },
  },
}));

import api from '../../services/api.js';

const departments = [
  { id: 'dept-1', name: 'Roads', description: 'Road repairs' },
  { id: 'dept-2', name: 'Water', description: null },
];

describe('AdminDepartmentsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.get.mockResolvedValue({ data: { departments } });
  });

  it('lists departments loaded from the API', async () => {
    render(<AdminDepartmentsPage />);
    expect(await screen.findByText('Roads')).toBeInTheDocument();
    expect(screen.getByText('Water')).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith('/api/departments');
  });

  it('creates a department with the correct payload', async () => {
    api.post.mockResolvedValueOnce({ data: { id: 'dept-3' } });
    const user = userEvent.setup();
    render(<AdminDepartmentsPage />);
    await screen.findByText('Roads');

    await user.type(screen.getByLabelText('Department name'), 'Electricity');
    await user.type(screen.getByLabelText('Department description'), 'Street lights');
    await user.click(screen.getByRole('button', { name: 'Add Department' }));

    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith('/api/departments', {
        name: 'Electricity',
        description: 'Street lights',
      });
    });
  });

  it('edits a department through PATCH', async () => {
    api.patch.mockResolvedValueOnce({ data: { id: 'dept-1' } });
    const user = userEvent.setup();
    render(<AdminDepartmentsPage />);
    await screen.findByText('Roads');

    await user.click(screen.getAllByRole('button', { name: 'Edit' })[0]);
    const nameInput = screen.getByLabelText('Edit department name');
    await user.clear(nameInput);
    await user.type(nameInput, 'Highways');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(api.patch).toHaveBeenCalledWith('/api/departments/dept-1', {
        name: 'Highways',
        description: 'Road repairs',
      });
    });
  });

  it('shows a 409 message when deleting a department still in use', async () => {
    api.delete.mockRejectedValueOnce({
      response: { status: 409, data: { error: { message: 'Department in use' } } },
    });
    const user = userEvent.setup();
    render(<AdminDepartmentsPage />);
    await screen.findByText('Roads');

    await user.click(screen.getAllByRole('button', { name: 'Delete' })[0]);

    expect(await screen.findByRole('alert')).toHaveTextContent('Department in use');
    expect(api.delete).toHaveBeenCalledWith('/api/departments/dept-1');
  });
});
