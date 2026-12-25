import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AdminUsersPage from '../AdminUsersPage.jsx';

vi.mock('../../services/api.js', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(),
    interceptors: {
      request: { use: vi.fn() },
      response: { use: vi.fn() },
    },
  },
}));

import api from '../../services/api.js';

const departments = [
  { id: 'dept-1', name: 'Roads' },
  { id: 'dept-2', name: 'Water' },
];

const users = [
  {
    user_id: 'user-1',
    full_name: 'Officer One',
    email: 'officer1@example.com',
    role: 'officer',
    department_id: 'dept-1',
    is_active: true,
  },
  {
    user_id: 'user-2',
    full_name: 'Officer Two',
    email: 'officer2@example.com',
    role: 'officer',
    department_id: 'dept-2',
    is_active: false,
  },
];

function mockGet() {
  api.get.mockImplementation((url) => {
    if (url === '/api/departments') return Promise.resolve({ data: { departments } });
    if (url === '/api/users') {
      return Promise.resolve({
        data: { users, pagination: { page: 1, limit: 20, total: 2, pages: 1 } },
      });
    }
    return Promise.reject(new Error(`Unexpected GET ${url}`));
  });
}

describe('AdminUsersPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGet();
  });

  it('creates a user with the correct request body', async () => {
    api.post.mockResolvedValueOnce({ data: { user_id: 'user-3' } });
    const user = userEvent.setup();
    render(<AdminUsersPage />);
    await screen.findByText('Officer One');

    await user.type(screen.getByLabelText('Full name'), 'New Officer');
    await user.type(screen.getByLabelText('Email'), 'new@example.com');
    await user.type(screen.getByLabelText('Password'), 'Secret123!');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Role' }), 'officer');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Department' }), 'dept-1');
    await user.click(screen.getByRole('button', { name: 'Create User' }));

    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith('/api/users', {
        fullName: 'New Officer',
        email: 'new@example.com',
        password: 'Secret123!',
        role: 'officer',
        departmentId: 'dept-1',
      });
    });
  });

  it('loads department options for the create form and filters', async () => {
    render(<AdminUsersPage />);
    await screen.findByText('Officer One');
    expect(api.get).toHaveBeenCalledWith('/api/departments');
    const departmentSelect = screen.getByRole('combobox', { name: 'Department' });
    expect(departmentSelect).toHaveTextContent('Roads');
    expect(departmentSelect).toHaveTextContent('Water');
  });

  it('applies role and department filters to the list request', async () => {
    const user = userEvent.setup();
    render(<AdminUsersPage />);
    await screen.findByText('Officer One');

    await user.selectOptions(screen.getByRole('combobox', { name: 'Filter by role' }), 'officer');
    await user.selectOptions(
      screen.getByRole('combobox', { name: 'Filter by department' }),
      'dept-2'
    );
    await user.click(screen.getByRole('button', { name: 'Apply Filters' }));

    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith(
        '/api/users',
        expect.objectContaining({
          params: expect.objectContaining({ page: 1, role: 'officer', departmentId: 'dept-2' }),
        })
      );
    });
  });

  it('updates a user department with PATCH', async () => {
    api.patch.mockResolvedValueOnce({ data: { user_id: 'user-1' } });
    const user = userEvent.setup();
    render(<AdminUsersPage />);
    await screen.findByText('Officer One');

    await user.selectOptions(screen.getByLabelText('Department for Officer One'), 'dept-2');
    await waitFor(() => {
      expect(api.patch).toHaveBeenCalledWith('/api/users/user-1', { departmentId: 'dept-2' });
    });
  });

  it('toggles a user active state with PATCH', async () => {
    api.patch.mockResolvedValueOnce({ data: { user_id: 'user-1' } });
    const user = userEvent.setup();
    render(<AdminUsersPage />);
    await screen.findByText('Officer One');

    await user.click(screen.getByRole('button', { name: 'Deactivate' }));
    await waitFor(() => {
      expect(api.patch).toHaveBeenCalledWith('/api/users/user-1', { isActive: false });
    });
  });
});
