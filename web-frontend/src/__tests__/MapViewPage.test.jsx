import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import MapViewPage, { createStatusMarkerIcon } from '../pages/MapViewPage.jsx';
import api from '../services/api.js';

vi.mock('../services/api.js', () => ({
  default: { get: vi.fn(), patch: vi.fn(), post: vi.fn() },
}));

// react-leaflet needs a real layout/canvas, which jsdom does not provide.
vi.mock('react-leaflet', () => ({
  MapContainer: ({ children }) => <div data-testid="map">{children}</div>,
  TileLayer: () => null,
  Marker: ({ position, icon, children }) => (
    <div
      data-testid="marker"
      data-position={position.join(',')}
      data-icon-class={icon?.options?.className}
      data-icon-html={icon?.options?.html}
    >
      {children}
    </div>
  ),
  Popup: ({ children }) => <div data-testid="popup">{children}</div>,
}));

vi.mock('leaflet', () => ({
  divIcon: (options) => ({ options }),
}));

vi.mock('../leaflet-setup.js', () => ({}));

const MARKERS = [
  {
    reportId: 'r-1',
    latitude: 9.03,
    longitude: 38.74,
    status: 'Submitted',
    category: 'Road Damage',
  },
  {
    reportId: 'r-2',
    latitude: 9.04,
    longitude: 38.75,
    status: 'InProgress',
  },
];

function renderPage() {
  return render(
    <MemoryRouter>
      <MapViewPage />
    </MemoryRouter>
  );
}

describe('MapViewPage (FR-UI-03, Req 21.2)', () => {
  beforeEach(() => {
    api.get.mockReset();
    api.get.mockResolvedValue({ data: { markers: MARKERS } });
  });

  it('loads markers and renders status-specific CSS class per marker', async () => {
    renderPage();

    const markers = await screen.findAllByTestId('marker');
    expect(api.get).toHaveBeenCalledWith('/api/geo/markers');
    expect(markers).toHaveLength(2);

    expect(markers[0]).toHaveAttribute('data-icon-class', 'map-marker marker-status-submitted');
    expect(markers[1]).toHaveAttribute('data-icon-class', 'map-marker marker-status-inprogress');
    expect(markers[0]).toHaveAttribute('data-position', '9.03,38.74');
    expect(markers[0]).toHaveAttribute(
      'data-icon-html',
      '<span class="map-marker__dot"></span>'
    );

    expect(createStatusMarkerIcon('Assigned').options.className).toBe(
      'map-marker marker-status-assigned'
    );
    expect(createStatusMarkerIcon('Resolved').options.className).toBe(
      'map-marker marker-status-resolved'
    );
    expect(createStatusMarkerIcon('Rejected').options.className).toBe(
      'map-marker marker-status-rejected'
    );
    expect(createStatusMarkerIcon('Unknown').options.className).toBe(
      'map-marker marker-status-default'
    );
  });

  it('shows status, category, and report link in popup', async () => {
    renderPage();
    await screen.findAllByTestId('marker');

    const popups = screen.getAllByTestId('popup');
    expect(popups).toHaveLength(2);

    expect(within(popups[0]).getByText('Submitted')).toBeInTheDocument();
    expect(within(popups[0]).getByText('Road Damage')).toBeInTheDocument();
    expect(within(popups[0]).getByRole('link', { name: 'View report' })).toHaveAttribute(
      'href',
      '/reports/r-1'
    );

    expect(within(popups[1]).getByText('In Progress')).toBeInTheDocument();
    expect(within(popups[1]).getByText('Category unavailable')).toBeInTheDocument();
    expect(within(popups[1]).getByRole('link', { name: 'View report' })).toHaveAttribute(
      'href',
      '/reports/r-2'
    );
  });

  it('shows error when markers fail to load', async () => {
    api.get.mockRejectedValueOnce(new Error('geo-service unavailable'));

    renderPage();

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/failed to load map markers/i);
  });
});
