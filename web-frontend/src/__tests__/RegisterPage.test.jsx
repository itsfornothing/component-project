/**
 * RegisterPage component tests
 * Validates: Requirements 1.1, 1.3, 1.7, 20.1
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';
import RegisterPage from '../pages/RegisterPage.jsx';

// Mock the api module
vi.mock('../services/api.js', () => ({
  default: {
    post: vi.fn(),
    interceptors: {
      request: { use: vi.fn() },
      response: { use: vi.fn() },
    },
  },
}));

import api from '../services/api.js';

function LoginStub() {
  const location = useLocation();
  return (
    <div>
      <div>Login Page</div>
      {location.state?.successMessage && <p role="status">{location.state.successMessage}</p>}
    </div>
  );
}

function renderRegisterPage() {
  render(
    <MemoryRouter initialEntries={['/register']}>
      <Routes>
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/login" element={<LoginStub />} />
      </Routes>
    </MemoryRouter>
  );
}

async function fillAndSubmit({
  fullName = 'Alice Smith',
  email = 'alice@example.com',
  password = 'password123',
} = {}) {
  await userEvent.type(screen.getByLabelText(/full name/i), fullName);
  await userEvent.type(screen.getByLabelText(/email/i), email);
  await userEvent.type(screen.getByLabelText(/password/i), password);
  await userEvent.click(screen.getByRole('button', { name: /create account/i }));
}

describe('RegisterPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('form submission — correct endpoint', () => {
    it('calls POST /api/auth/register with fullName, email, and password', async () => {
      api.post.mockResolvedValueOnce({ data: {}, status: 201 });

      renderRegisterPage();
      await fillAndSubmit({
        fullName: 'Bob Jones',
        email: 'bob@example.com',
        password: 'secure456',
      });

      await waitFor(() => {
        expect(api.post).toHaveBeenCalledWith('/api/auth/register', {
          fullName: 'Bob Jones',
          email: 'bob@example.com',
          password: 'secure456',
        });
      });
    });

    it('does NOT send a role field in the request body (Req 1.3)', async () => {
      api.post.mockResolvedValueOnce({ data: {}, status: 201 });

      renderRegisterPage();
      await fillAndSubmit();

      await waitFor(() => {
        expect(api.post).toHaveBeenCalledOnce();
      });

      const [, body] = api.post.mock.calls[0];
      expect(body).not.toHaveProperty('role');
    });
  });

  describe('successful registration — redirect to /login', () => {
    it('navigates to /login after a 201 response', async () => {
      api.post.mockResolvedValueOnce({ data: {}, status: 201 });

      renderRegisterPage();
      await fillAndSubmit();

      await waitFor(() => {
        expect(screen.getByText('Login Page')).toBeInTheDocument();
      });
    });

    it('passes a success message to the login page', async () => {
      api.post.mockResolvedValueOnce({ data: {}, status: 201 });

      renderRegisterPage();
      await fillAndSubmit();

      await waitFor(() => {
        expect(screen.getByRole('status').textContent).toMatch(/registration successful/i);
      });
    });
  });

  describe('error handling — 409 EMAIL_CONFLICT', () => {
    it('shows an email-conflict error message on 409', async () => {
      api.post.mockRejectedValueOnce({
        response: {
          status: 409,
          data: { error: { code: 'EMAIL_CONFLICT', message: 'Email already registered' } },
        },
      });

      renderRegisterPage();
      await fillAndSubmit();

      await waitFor(() => {
        expect(screen.getByRole('alert')).toBeInTheDocument();
        expect(screen.getByRole('alert').textContent).toMatch(/already exists/i);
      });
    });

    it('stays on the register page after 409', async () => {
      api.post.mockRejectedValueOnce({
        response: {
          status: 409,
          data: { error: { code: 'EMAIL_CONFLICT', message: 'Email already registered' } },
        },
      });

      renderRegisterPage();
      await fillAndSubmit();

      await waitFor(() => {
        expect(screen.getByRole('alert')).toBeInTheDocument();
      });

      // Check we're still on register page by checking for the heading
      expect(
        screen.getByRole('heading', { name: /create a civiclink account/i })
      ).toBeInTheDocument();
    });
  });

  describe('error handling — 422 validation failure', () => {
    it('shows a validation error message on 422', async () => {
      api.post.mockRejectedValueOnce({
        response: {
          status: 422,
          data: {
            error: { code: 'VALIDATION_ERROR', message: 'Password must be at least 8 characters.' },
          },
        },
      });

      renderRegisterPage();
      await fillAndSubmit();

      await waitFor(() => {
        expect(screen.getByRole('alert')).toBeInTheDocument();
        expect(screen.getByRole('alert').textContent).toMatch(/at least 8/i);
      });
    });

    it('shows an inline field error for a short password before calling the API', async () => {
      renderRegisterPage();
      await fillAndSubmit({ password: 'short' });

      await waitFor(() => {
        expect(screen.getByText(/at least 8 characters/i)).toBeInTheDocument();
      });
      expect(api.post).not.toHaveBeenCalled();
    });

    it('shows a generic validation message when server provides no detail', async () => {
      api.post.mockRejectedValueOnce({
        response: { status: 422, data: {} },
      });

      renderRegisterPage();
      await fillAndSubmit();

      await waitFor(() => {
        expect(screen.getByRole('alert')).toBeInTheDocument();
        expect(screen.getByRole('alert').textContent).toMatch(/check your input/i);
      });
    });
  });
});
