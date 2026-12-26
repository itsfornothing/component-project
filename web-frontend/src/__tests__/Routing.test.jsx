import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import AuthContext from '../context/AuthContext.jsx';
import HomeRedirect from '../components/HomeRedirect.jsx';
import NotFoundPage from '../pages/NotFoundPage.jsx';

vi.mock('../services/api.js', () => ({
  default: {
    get: vi.fn().mockResolvedValue({ data: { count: 0, notifications: [] } }),
    interceptors: {
      request: { use: vi.fn() },
      response: { use: vi.fn() },
    },
  },
}));

function renderHomeRedirect(authValue) {
  return render(
    <AuthContext.Provider value={authValue}>
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route path="/" element={<HomeRedirect />} />
          <Route path="/login" element={<div>Login Page</div>} />
          <Route path="/dashboard" element={<div>Citizen Home</div>} />
          <Route path="/queue" element={<div>Officer Home</div>} />
          <Route path="/admin/reports" element={<div>Admin Home</div>} />
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider>
  );
}

function renderNotFound(authValue) {
  return render(
    <AuthContext.Provider value={authValue}>
      <MemoryRouter initialEntries={['/does-not-exist']}>
        <Routes>
          <Route path="/does-not-exist" element={<NotFoundPage />} />
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider>
  );
}

const auth = (user) => ({
  isAuthenticated: Boolean(user),
  user,
  token: user ? 'fake-token' : null,
  login: vi.fn(),
  logout: vi.fn(),
});

describe('HomeRedirect', () => {
  it('sends visitors to login', () => {
    renderHomeRedirect(auth(null));
    expect(screen.getByText('Login Page')).toBeInTheDocument();
  });

  it('sends citizens, officers and admins to their role homes', () => {
    const { unmount: unmountCitizen } = renderHomeRedirect(auth({ role: 'citizen' }));
    expect(screen.getByText('Citizen Home')).toBeInTheDocument();
    unmountCitizen();

    const { unmount: unmountOfficer } = renderHomeRedirect(auth({ role: 'officer' }));
    expect(screen.getByText('Officer Home')).toBeInTheDocument();
    unmountOfficer();

    renderHomeRedirect(auth({ role: 'admin' }));
    expect(screen.getByText('Admin Home')).toBeInTheDocument();
  });
});

describe('NotFoundPage', () => {
  it('shows a 404 with a role-aware home button for signed-in users', () => {
    renderNotFound(auth({ role: 'admin' }));

    expect(screen.getByText(/404/)).toBeInTheDocument();
    const homeLink = screen.getByRole('link', { name: 'Go to all reports' });
    expect(homeLink).toHaveAttribute('href', '/admin/reports');
  });

  it('gives visitors a way to sign in', () => {
    renderNotFound(auth(null));

    expect(screen.getByText(/404/)).toBeInTheDocument();
    const loginLink = screen.getByRole('link', { name: 'Go to sign in' });
    expect(loginLink).toHaveAttribute('href', '/login');
  });
});
