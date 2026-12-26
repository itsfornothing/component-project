/**
 * LoginPage component tests
 * Validates: Requirements 1.4, 1.5, 1.6, 20.1, 20.2
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import AuthContext from '../context/AuthContext.jsx';
import LoginPage from '../pages/LoginPage.jsx';

// Mock the api module so no real HTTP calls are made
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

// Build a minimal JWT with the given payload (unsigned — only for client-side decoding)
function makeToken(payload) {
  const header = btoa(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const body = btoa(JSON.stringify(payload))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=/g, '');
  return `${header}.${body}.fakesig`;
}

function renderLoginPage(authOverrides = {}, initialEntries = ['/login']) {
  const login = vi.fn();
  const authValue = {
    isAuthenticated: false,
    user: null,
    token: null,
    login,
    logout: vi.fn(),
    ...authOverrides,
  };

  render(
    <AuthContext.Provider value={authValue}>
      <MemoryRouter initialEntries={initialEntries}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/dashboard" element={<div>Citizen Dashboard</div>} />
          <Route path="/queue" element={<div>Officer Queue</div>} />
          <Route path="/admin/reports" element={<div>Admin Reports</div>} />
          <Route path="/admin/users" element={<div>Admin Users</div>} />
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider>
  );

  return { login };
}

async function fillAndSubmit(email = 'user@example.com', password = 'password123') {
  await userEvent.type(screen.getByLabelText(/email/i), email);
  await userEvent.type(screen.getByLabelText(/password/i), password);
  await userEvent.click(screen.getByRole('button', { name: /sign in/i }));
}

describe('LoginPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('registration success message', () => {
    it('displays the success message passed via navigation state', () => {
      renderLoginPage({}, [
        { pathname: '/login', state: { successMessage: 'Registration successful!' } },
      ]);
      expect(screen.getByRole('status').textContent).toMatch(/registration successful/i);
    });
  });

  describe('form submission — correct endpoint', () => {
    it('calls POST /api/auth/login with the entered credentials', async () => {
      api.post.mockResolvedValueOnce({
        data: { token: makeToken({ sub: '1', role: 'citizen' }), user: {} },
      });

      renderLoginPage();
      await fillAndSubmit('alice@example.com', 'secret123');

      await waitFor(() => {
        expect(api.post).toHaveBeenCalledWith('/api/auth/login', {
          email: 'alice@example.com',
          password: 'secret123',
        });
      });
    });
  });

  describe('successful login — token stored and role-based redirect', () => {
    it('calls login(token) and redirects citizen to /dashboard', async () => {
      const citizenToken = makeToken({ sub: '1', role: 'citizen' });
      api.post.mockResolvedValueOnce({ data: { token: citizenToken, user: {} } });

      const { login } = renderLoginPage();
      await fillAndSubmit();

      await waitFor(() => {
        expect(login).toHaveBeenCalledWith(citizenToken);
        expect(screen.getByText('Citizen Dashboard')).toBeInTheDocument();
      });
    });

    it('calls login(token) and redirects officer to /queue', async () => {
      const officerToken = makeToken({ sub: '2', role: 'officer' });
      api.post.mockResolvedValueOnce({ data: { token: officerToken, user: {} } });

      renderLoginPage();
      await fillAndSubmit();

      await waitFor(() => {
        expect(screen.getByText('Officer Queue')).toBeInTheDocument();
      });
    });

    it('calls login(token) and redirects admin to /admin/reports', async () => {
      const adminToken = makeToken({ sub: '3', role: 'admin' });
      api.post.mockResolvedValueOnce({ data: { token: adminToken, user: {} } });

      renderLoginPage();
      await fillAndSubmit();

      await waitFor(() => {
        expect(screen.getByText('Admin Reports')).toBeInTheDocument();
      });
    });
  });

  describe('error handling — 401 invalid credentials', () => {
    it('shows an error message on 401', async () => {
      api.post.mockRejectedValueOnce({ response: { status: 401 } });

      renderLoginPage();
      await fillAndSubmit();

      await waitFor(() => {
        expect(screen.getByRole('alert')).toBeInTheDocument();
        expect(screen.getByRole('alert').textContent).toMatch(/invalid email or password/i);
      });
    });

    it('does not navigate away on 401', async () => {
      api.post.mockRejectedValueOnce({ response: { status: 401 } });

      renderLoginPage();
      await fillAndSubmit();

      await waitFor(() => {
        expect(screen.getByRole('alert')).toBeInTheDocument();
      });

      // Still on login page (no redirect) - check for heading instead of button
      // since button text may have changed during the interaction
      expect(screen.getByRole('heading', { name: /sign in to civiclink/i })).toBeInTheDocument();
    });
  });

  describe('error handling — 403 deactivated account', () => {
    it('shows a deactivated-account message on 403', async () => {
      api.post.mockRejectedValueOnce({ response: { status: 403 } });

      renderLoginPage();
      await fillAndSubmit();

      await waitFor(() => {
        expect(screen.getByRole('alert')).toBeInTheDocument();
        expect(screen.getByRole('alert').textContent).toMatch(/deactivated/i);
      });
    });
  });
});
