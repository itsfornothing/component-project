/**
 * NewReportPage component tests
 * Validates: Requirements 21.1, 6.5 (map interaction, reverse geocode debounce,
 * category loading, multipart submission, error handling)
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import AuthContext from '../../context/AuthContext.jsx';
import NewReportPage from '../NewReportPage.jsx';

// ─── Mock react-leaflet ────────────────────────────────────────────────────────
// react-leaflet requires a real DOM with canvas support which jsdom does not
// provide. We replace it with a lightweight stand-in that exposes a click
// handler the tests can call directly.

let _clickHandler = null;

vi.mock('react-leaflet', () => ({
  MapContainer: ({ children, center, zoom }) => (
    <div data-testid="map-container" data-center={center?.join(',')} data-zoom={zoom}>
      {children}
    </div>
  ),
  TileLayer: () => null,
  Marker: ({ position }) => (
    <div data-testid="map-marker" data-lat={position[0]} data-lng={position[1]} />
  ),
  useMapEvents: (handlers) => {
    // Store the click handler so tests can trigger it
    _clickHandler = handlers.click;
    return null;
  },
}));

// ─── Mock api ─────────────────────────────────────────────────────────────────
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

// ─── Mock leaflet-setup (no-op) ───────────────────────────────────────────────
vi.mock('../../leaflet-setup.js', () => ({}));

// ─── Helpers ──────────────────────────────────────────────────────────────────
const mockAuthValue = {
  isAuthenticated: true,
  user: { sub: 'user-1', role: 'citizen' },
  token: 'fake-token',
  login: vi.fn(),
  logout: vi.fn(),
};

const sampleCategories = [
  { id: 1, name: 'Road Damage' },
  { id: 2, name: 'Streetlight' },
  { id: 3, name: 'Drainage' },
];

function renderPage() {
  render(
    <AuthContext.Provider value={mockAuthValue}>
      <MemoryRouter initialEntries={['/reports/new']}>
        <Routes>
          <Route path="/reports/new" element={<NewReportPage />} />
          <Route path="/reports/:id" element={<div>Report Detail</div>} />
          <Route path="/dashboard" element={<div>Dashboard</div>} />
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider>
  );
}

/** Simulate a map click at the given coordinates */
function simulateMapClick(lat, lng) {
  if (_clickHandler) {
    act(() => {
      _clickHandler({ latlng: { lat, lng } });
    });
  }
}

describe('NewReportPage', () => {
  let user;

  beforeEach(() => {
    _clickHandler = null;
    vi.clearAllMocks();
    // shouldAdvanceTime keeps waitFor's real-timer polling alive while still
    // allowing deterministic manual advancement of the 500 ms debounce timer.
    vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 10 });
    user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    // Default: categories load OK, reverse geocode returns an address
    api.get.mockImplementation((url) => {
      if (url === '/api/categories') {
        return Promise.resolve({ data: sampleCategories });
      }
      if (url === '/api/geo/reverse') {
        return Promise.resolve({ data: '12 High Street, London' });
      }
      return Promise.reject(new Error(`Unexpected GET ${url}`));
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  // ── Category list loaded from API ──────────────────────────────────────────

  describe('category list', () => {
    it('calls GET /api/categories on mount', async () => {
      renderPage();
      await waitFor(() => {
        expect(api.get).toHaveBeenCalledWith('/api/categories');
      });
    });

    it('populates the category dropdown with API results', async () => {
      renderPage();
      await waitFor(() => {
        expect(screen.getByRole('option', { name: 'Road Damage' })).toBeInTheDocument();
        expect(screen.getByRole('option', { name: 'Streetlight' })).toBeInTheDocument();
        expect(screen.getByRole('option', { name: 'Drainage' })).toBeInTheDocument();
      });
    });
  });

  // ── Map click updates form lat/lng ─────────────────────────────────────────

  describe('map click sets lat/lng', () => {
    it('renders the map container', async () => {
      renderPage();
      await waitFor(() => {
        expect(screen.getByTestId('map-container')).toBeInTheDocument();
      });
    });

    it('opens the map on the Ethiopia service area (Addis Ababa)', async () => {
      renderPage();
      const map = await screen.findByTestId('map-container');
      expect(map).toHaveAttribute('data-center', '9.03,38.74');
      expect(map).toHaveAttribute('data-zoom', '6');
    });

    it('shows a marker after a map click', async () => {
      renderPage();
      // Wait for categories to load so MapClickHandler is mounted
      await waitFor(() => expect(screen.getByTestId('map-container')).toBeInTheDocument());

      simulateMapClick(51.5, -0.1);

      await waitFor(() => {
        const marker = screen.getByTestId('map-marker');
        expect(marker).toBeInTheDocument();
        expect(marker).toHaveAttribute('data-lat', '51.5');
        expect(marker).toHaveAttribute('data-lng', '-0.1');
      });
    });

    it('updates the hidden latitude and longitude inputs after a click', async () => {
      renderPage();
      await waitFor(() => expect(screen.getByTestId('map-container')).toBeInTheDocument());

      simulateMapClick(48.8566, 2.3522);

      await waitFor(() => {
        expect(screen.getByTestId('latitude-input')).toHaveValue('48.8566');
        expect(screen.getByTestId('longitude-input')).toHaveValue('2.3522');
      });
    });
  });

  // ── Reverse geocode debounced ──────────────────────────────────────────────

  describe('reverse geocode debounce', () => {
    it('does not call GET /api/geo/reverse immediately on click', async () => {
      renderPage();
      await waitFor(() => expect(screen.getByTestId('map-container')).toBeInTheDocument());
      // Reset call count after categories load
      api.get.mockClear();

      simulateMapClick(51.5, -0.1);

      // Advance time by less than the debounce threshold (500 ms)
      act(() => vi.advanceTimersByTime(400));

      expect(api.get).not.toHaveBeenCalledWith('/api/geo/reverse', expect.anything());
    });

    it('calls GET /api/geo/reverse after 500 ms debounce', async () => {
      renderPage();
      await waitFor(() => expect(screen.getByTestId('map-container')).toBeInTheDocument());
      api.get.mockClear();

      simulateMapClick(51.5, -0.1);

      act(() => vi.advanceTimersByTime(500));

      await waitFor(() => {
        expect(api.get).toHaveBeenCalledWith(
          '/api/geo/reverse',
          expect.objectContaining({ params: { lat: 51.5, lng: -0.1 } })
        );
      });
    });

    it('debounces multiple rapid clicks — only the last one triggers geocode', async () => {
      renderPage();
      await waitFor(() => expect(screen.getByTestId('map-container')).toBeInTheDocument());
      api.get.mockClear();

      // Rapid clicks
      simulateMapClick(10.0, 20.0);
      act(() => vi.advanceTimersByTime(100));
      simulateMapClick(11.0, 21.0);
      act(() => vi.advanceTimersByTime(100));
      simulateMapClick(12.0, 22.0);

      // Fire the final debounce
      act(() => vi.advanceTimersByTime(500));

      await waitFor(() => {
        const reverseCalls = api.get.mock.calls.filter((c) => c[0] === '/api/geo/reverse');
        expect(reverseCalls).toHaveLength(1);
        expect(reverseCalls[0][1]).toMatchObject({ params: { lat: 12.0, lng: 22.0 } });
      });
    });

    it('displays the address returned by reverse geocode', async () => {
      renderPage();
      await waitFor(() => expect(screen.getByTestId('map-container')).toBeInTheDocument());

      simulateMapClick(51.5, -0.1);
      act(() => vi.advanceTimersByTime(500));

      await waitFor(() => {
        expect(screen.getByText(/12 High Street, London/)).toBeInTheDocument();
      });
    });

    it('displays raw coordinates when reverse geocode fails', async () => {
      api.get.mockImplementation((url) => {
        if (url === '/api/categories') return Promise.resolve({ data: sampleCategories });
        if (url === '/api/geo/reverse') return Promise.reject(new Error('Nominatim down'));
        return Promise.reject(new Error(`Unexpected ${url}`));
      });

      renderPage();
      await waitFor(() => expect(screen.getByTestId('map-container')).toBeInTheDocument());

      simulateMapClick(51.5, -0.1);
      act(() => vi.advanceTimersByTime(500));

      await waitFor(() => {
        expect(screen.getByText(/51\.5.*-0\.1/)).toBeInTheDocument();
      });
    });
  });

  // ── Form posts multipart data with correct field names ─────────────────────

  describe('form submission', () => {
    async function fillAndSubmit() {
      // Wait for categories to be loaded
      await waitFor(() =>
        expect(screen.getByRole('option', { name: 'Road Damage' })).toBeInTheDocument()
      );

      // Click map to set location (must come before submit validation)
      simulateMapClick(51.5, -0.1);
      act(() => vi.advanceTimersByTime(500));

      await user.type(screen.getByLabelText(/title/i), 'Test Report');
      await user.type(screen.getByLabelText(/description/i), 'Some description text');
      await user.selectOptions(screen.getByLabelText(/category/i), 'Road Damage');
    }

    it('posts to /api/reports as multipart/form-data with correct field names', async () => {
      api.post.mockResolvedValueOnce({ data: { id: 'new-report-id' } });

      renderPage();
      await fillAndSubmit();

      await user.click(screen.getByRole('button', { name: /submit report/i }));

      await waitFor(() => {
        expect(api.post).toHaveBeenCalledOnce();
        const [url, body, config] = api.post.mock.calls[0];
        expect(url).toBe('/api/reports');
        expect(body).toBeInstanceOf(FormData);
        expect(body.get('title')).toBe('Test Report');
        expect(body.get('description')).toBe('Some description text');
        expect(body.get('category')).toBe('Road Damage');
        expect(body.get('latitude')).toBe('51.5');
        expect(body.get('longitude')).toBe('-0.1');
        expect(config?.headers?.['Content-Type']).toBe('multipart/form-data');
      });
    });

    it('includes photo in FormData when a file is selected', async () => {
      api.post.mockResolvedValueOnce({ data: { id: 'new-report-id' } });

      renderPage();
      await fillAndSubmit();

      const file = new File(['fake-image'], 'test.jpg', { type: 'image/jpeg' });
      const photoInput = screen.getByLabelText(/photo/i);
      await user.upload(photoInput, file);

      await user.click(screen.getByRole('button', { name: /submit report/i }));

      await waitFor(() => {
        const [, body] = api.post.mock.calls[0];
        expect(body.get('photo')).toBeTruthy();
      });
    });

    it('does not include photo field when no file is selected', async () => {
      api.post.mockResolvedValueOnce({ data: { id: 'new-report-id' } });

      renderPage();
      await fillAndSubmit();

      await user.click(screen.getByRole('button', { name: /submit report/i }));

      await waitFor(() => {
        const [, body] = api.post.mock.calls[0];
        expect(body.get('photo')).toBeNull();
      });
    });

    it('shows error when no location has been selected on submit', async () => {
      renderPage();
      await waitFor(() =>
        expect(screen.getByRole('option', { name: 'Road Damage' })).toBeInTheDocument()
      );

      await user.type(screen.getByLabelText(/title/i), 'No Location Report');
      await user.type(screen.getByLabelText(/description/i), 'No location');
      await user.selectOptions(screen.getByLabelText(/category/i), 'Road Damage');
      await user.click(screen.getByRole('button', { name: /submit report/i }));

      await waitFor(() => {
        expect(screen.getByRole('alert')).toBeInTheDocument();
        expect(screen.getByRole('alert').textContent).toMatch(/click on the map/i);
      });
      expect(api.post).not.toHaveBeenCalled();
    });
  });

  // ── Error messages ─────────────────────────────────────────────────────────

  describe('error messages', () => {
    async function submitWithLocation() {
      await waitFor(() =>
        expect(screen.getByRole('option', { name: 'Road Damage' })).toBeInTheDocument()
      );
      simulateMapClick(51.5, -0.1);
      act(() => vi.advanceTimersByTime(500));
      await user.type(screen.getByLabelText(/title/i), 'Title');
      await user.type(screen.getByLabelText(/description/i), 'Desc');
      await user.selectOptions(screen.getByLabelText(/category/i), 'Road Damage');
      await user.click(screen.getByRole('button', { name: /submit report/i }));
    }

    it('shows 422 error message for invalid location', async () => {
      api.post.mockRejectedValueOnce({
        response: {
          status: 422,
          data: { error: { code: 'INVALID_COORDINATES', message: 'outside service area' } },
        },
      });

      renderPage();
      await submitWithLocation();

      await waitFor(() => {
        expect(screen.getByRole('alert')).toBeInTheDocument();
        expect(screen.getByRole('alert').textContent).toMatch(/invalid location/i);
        expect(screen.getByRole('alert').textContent).toMatch(/service area \(Ethiopia\)/i);
      });
    });

    it('shows the backend message for non-location 422 errors', async () => {
      api.post.mockRejectedValueOnce({
        response: {
          status: 422,
          data: { error: { code: 'INVALID_CATEGORY', message: 'Unknown category' } },
        },
      });

      renderPage();
      await submitWithLocation();

      await waitFor(() => {
        expect(screen.getByRole('alert')).toBeInTheDocument();
        expect(screen.getByRole('alert').textContent).toMatch(/unknown category/i);
        expect(screen.getByRole('alert').textContent).not.toMatch(/invalid location/i);
      });
    });

    it('shows 503 error message when service is unavailable', async () => {
      api.post.mockRejectedValueOnce({ response: { status: 503 } });

      renderPage();
      await submitWithLocation();

      await waitFor(() => {
        expect(screen.getByRole('alert')).toBeInTheDocument();
        expect(screen.getByRole('alert').textContent).toMatch(/service unavailable/i);
        expect(screen.getByRole('alert').textContent).toMatch(/try again later/i);
      });
    });
  });
});
