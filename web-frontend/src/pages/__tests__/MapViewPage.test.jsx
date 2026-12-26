import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import MapViewPage from '../MapViewPage.jsx';

vi.mock('../../services/api.js', () => ({
  default: {
    get: vi.fn(),
    interceptors: {
      request: { use: vi.fn() },
      response: { use: vi.fn() },
    },
  },
}));

vi.mock('leaflet', () => ({
  divIcon: vi.fn((options) => ({ options })),
}));

vi.mock('../../leaflet-setup.js', () => ({}));

vi.mock('react-leaflet', () => ({
  MapContainer: ({ children, center, zoom }) => (
    <div data-testid="map-container" data-center={center?.join(',')} data-zoom={zoom}>
      {children}
    </div>
  ),
  TileLayer: () => null,
  Marker: ({ position, icon, children }) => (
    <div
      data-testid="map-marker"
      data-lat={position[0]}
      data-lng={position[1]}
      data-icon-class={icon && icon.options ? icon.options.className : ''}
    >
      {children}
    </div>
  ),
  Popup: ({ children }) => <div data-testid="map-popup">{children}</div>,
}));

import api from '../../services/api.js';

const markers = [
  {
    reportId: 'r1',
    latitude: 51.5,
    longitude: -0.1,
    status: 'Submitted',
    category: 'Roads',
  },
  {
    reportId: 'r2',
    latitude: 52.0,
    longitude: 0.2,
    status: 'Resolved',
    category: 'Water',
  },
];

describe('MapViewPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.get.mockResolvedValue({ data: { markers } });
  });

  it('opens the map on the Ethiopia service area (Addis Ababa)', async () => {
    render(
      <MemoryRouter>
        <MapViewPage />
      </MemoryRouter>
    );
    const map = await screen.findByTestId('map-container');
    expect(map).toHaveAttribute('data-center', '9.03,38.74');
    expect(map).toHaveAttribute('data-zoom', '6');
  });

  it('loads markers and renders a status-specific CSS class per marker', async () => {
    render(
      <MemoryRouter>
        <MapViewPage />
      </MemoryRouter>
    );

    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/api/geo/markers'));
    const rendered = await screen.findAllByTestId('map-marker');
    expect(rendered).toHaveLength(2);
    expect(rendered[0]).toHaveAttribute(
      'data-icon-class',
      expect.stringContaining('marker-status-submitted')
    );
    expect(rendered[1]).toHaveAttribute(
      'data-icon-class',
      expect.stringContaining('marker-status-resolved')
    );
    expect(rendered[1]).toHaveAttribute('data-icon-class', expect.stringContaining('map-marker'));
    expect(rendered[0]).toHaveAttribute('data-lat', '51.5');
    expect(rendered[0]).toHaveAttribute('data-lng', '-0.1');
  });

  it('shows status, category, and report link in the marker popup', async () => {
    render(
      <MemoryRouter>
        <MapViewPage />
      </MemoryRouter>
    );
    await screen.findAllByTestId('map-marker');
    const popups = screen.getAllByTestId('map-popup');
    expect(popups[0]).toHaveTextContent('Submitted');
    expect(popups[0]).toHaveTextContent('Roads');
    const links = screen.getAllByRole('link', { name: 'View report' });
    expect(links[0]).toHaveAttribute('href', '/reports/r1');
    expect(links[1]).toHaveAttribute('href', '/reports/r2');
  });

  it('shows an error when markers fail to load', async () => {
    api.get.mockRejectedValueOnce({ response: { data: { error: { message: 'Geo down' } } } });
    render(
      <MemoryRouter>
        <MapViewPage />
      </MemoryRouter>
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('Geo down');
  });
});
