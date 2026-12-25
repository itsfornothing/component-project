/**
 * ReportDetailPage component tests
 * Validates: Requirements 13.7 (status timeline), 404 friendly message
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import AuthContext from '../../context/AuthContext.jsx';
import ReportDetailPage from '../ReportDetailPage.jsx';

// ─── Mocks ────────────────────────────────────────────────────────────────────

vi.mock('../../services/api.js', () => ({
  default: {
    get: vi.fn(),
    interceptors: {
      request: { use: vi.fn() },
      response: { use: vi.fn() },
    },
  },
}));

// useAuthedImage: return a simple src so photo tests do not need a real fetch
vi.mock('../../hooks/useAuthedImage.js', () => ({
  default: (url) => ({ src: url ? 'blob:fake' : null, loading: false, error: null }),
  useAuthedImage: (url) => ({ src: url ? 'blob:fake' : null, loading: false, error: null }),
}));

import api from '../../services/api.js';

// ─── Helpers ──────────────────────────────────────────────────────────────────

const mockAuthValue = {
  isAuthenticated: true,
  user: { sub: 'user-1', role: 'citizen' },
  token: 'fake-token',
  login: vi.fn(),
  logout: vi.fn(),
};

function renderPage(reportId = 'report-123') {
  render(
    <AuthContext.Provider value={mockAuthValue}>
      <MemoryRouter initialEntries={[`/reports/${reportId}`]}>
        <Routes>
          <Route path="/reports/:id" element={<ReportDetailPage />} />
          <Route path="/dashboard" element={<div>Dashboard</div>} />
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider>
  );
}

const sampleReport = {
  id: 'report-123',
  title: 'Large pothole near school',
  description: 'A large pothole has appeared on Oak Ave, causing vehicle damage.',
  category: 'Road Damage',
  status: 'Assigned',
  latitude: 51.5,
  longitude: -0.1,
  address_text: '12 Oak Avenue, London',
  photo_url: null,
  thumb_url: null,
  created_at: '2024-01-15T10:00:00Z',
  updated_at: '2024-01-16T09:00:00Z',
};

const sampleHistory = [
  {
    id: 'h1',
    report_id: 'report-123',
    from_status: 'Submitted',
    to_status: 'Assigned',
    changed_by: 'admin-1',
    note: 'Assigned to Roads department.',
    changed_at: '2024-01-16T09:00:00Z',
  },
];

describe('ReportDetailPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // ── Successful load ────────────────────────────────────────────────────────

  describe('successful load', () => {
    beforeEach(() => {
      api.get.mockImplementation((url) => {
        if (url === '/api/reports/report-123') return Promise.resolve({ data: sampleReport });
        if (url === '/api/workflow/reports/report-123/history')
          return Promise.resolve({ data: sampleHistory });
        return Promise.reject(new Error(`Unexpected GET ${url}`));
      });
    });

    it('fetches report and history on mount', async () => {
      renderPage();
      await waitFor(() => {
        expect(api.get).toHaveBeenCalledWith('/api/reports/report-123');
        expect(api.get).toHaveBeenCalledWith('/api/workflow/reports/report-123/history');
      });
    });

    it('renders the report title', async () => {
      renderPage();
      await waitFor(() => {
        expect(screen.getByText('Large pothole near school')).toBeInTheDocument();
      });
    });

    it('renders the report description', async () => {
      renderPage();
      await waitFor(() => {
        expect(screen.getByText(/large pothole has appeared/i)).toBeInTheDocument();
      });
    });

    it('renders a status badge using statusLabel', async () => {
      renderPage();
      await waitFor(() => {
        expect(screen.getByText('Large pothole near school')).toBeInTheDocument();
      });
      // Both the header badge and the timeline entry show the Assigned label
      const badges = screen.getAllByText('Assigned');
      expect(badges.length).toBeGreaterThanOrEqual(2);
      // Check that at least one badge has the StatusBadge component classes
      const badgeContainers = badges.map((badge) => badge.closest('span'));
      const hasStatusBadge = badgeContainers.some(
        (container) =>
          container &&
          container.classList.contains('inline-flex') &&
          container.classList.contains('rounded-full')
      );
      expect(hasStatusBadge).toBe(true);
    });

    it('renders the status timeline section', async () => {
      renderPage();
      await waitFor(() => {
        expect(screen.getByText(/status timeline/i)).toBeInTheDocument();
      });
    });

    it('renders history entries in the timeline', async () => {
      renderPage();
      await waitFor(() => {
        // from_status and to_status badges
        expect(screen.getByText('Submitted')).toBeInTheDocument();
        // Note text
        expect(screen.getByText('Assigned to Roads department.')).toBeInTheDocument();
      });
    });

    it('shows "no status changes" message when history is empty', async () => {
      api.get.mockImplementation((url) => {
        if (url === '/api/reports/report-123') return Promise.resolve({ data: sampleReport });
        if (url === '/api/workflow/reports/report-123/history')
          return Promise.resolve({ data: [] });
        return Promise.reject(new Error(`Unexpected ${url}`));
      });
      renderPage();
      await waitFor(() => {
        expect(screen.getByText(/no status changes recorded/i)).toBeInTheDocument();
      });
    });

    it('handles history response wrapped in { history: [] }', async () => {
      api.get.mockImplementation((url) => {
        if (url === '/api/reports/report-123') return Promise.resolve({ data: sampleReport });
        if (url === '/api/workflow/reports/report-123/history')
          return Promise.resolve({ data: { history: sampleHistory } });
        return Promise.reject(new Error(`Unexpected ${url}`));
      });
      renderPage();
      await waitFor(() => {
        expect(screen.getByText('Assigned to Roads department.')).toBeInTheDocument();
      });
    });
  });

  // ── 404 — not found or not accessible ─────────────────────────────────────

  describe('404 handling', () => {
    it('renders the friendly not-found message on 404', async () => {
      api.get.mockRejectedValue({ response: { status: 404 } });
      renderPage();
      await waitFor(() => {
        expect(screen.getByText(/report not found or not accessible/i)).toBeInTheDocument();
      });
    });

    it('renders the friendly not-found message on 403', async () => {
      api.get.mockRejectedValue({ response: { status: 403 } });
      renderPage();
      await waitFor(() => {
        expect(screen.getByText(/report not found or not accessible/i)).toBeInTheDocument();
      });
    });

    it('renders a back-to-dashboard link on not-found', async () => {
      api.get.mockRejectedValue({ response: { status: 404 } });
      renderPage();
      await waitFor(() => {
        expect(screen.getByRole('link', { name: /back to dashboard/i })).toBeInTheDocument();
      });
    });
  });

  // ── Generic error ──────────────────────────────────────────────────────────

  describe('generic error handling', () => {
    it('renders an error alert for unexpected errors', async () => {
      api.get.mockRejectedValue({ response: { status: 500 } });
      renderPage();
      await waitFor(() => {
        expect(screen.getByRole('alert')).toBeInTheDocument();
      });
    });
  });

  // ── Photo rendering ────────────────────────────────────────────────────────

  describe('photo display', () => {
    it('renders the photo when photo_url is set', async () => {
      const reportWithPhoto = {
        ...sampleReport,
        photo_url:
          'https://res.cloudinary.com/demo/image/upload/v1/civic-link/reports/r123/original.jpg',
      };
      api.get.mockImplementation((url) => {
        if (url === '/api/reports/report-123') return Promise.resolve({ data: reportWithPhoto });
        if (url === '/api/workflow/reports/report-123/history')
          return Promise.resolve({ data: [] });
        return Promise.reject(new Error(`Unexpected ${url}`));
      });
      renderPage();
      await waitFor(() => {
        expect(screen.getByRole('img', { name: /report photo/i })).toBeInTheDocument();
      });
    });

    it('does not render a photo section when photo_url is null', async () => {
      api.get.mockImplementation((url) => {
        if (url === '/api/reports/report-123') return Promise.resolve({ data: sampleReport });
        if (url === '/api/workflow/reports/report-123/history')
          return Promise.resolve({ data: [] });
        return Promise.reject(new Error(`Unexpected ${url}`));
      });
      renderPage();
      await waitFor(() => {
        expect(screen.queryByRole('img', { name: /report photo/i })).not.toBeInTheDocument();
      });
    });
  });
});
