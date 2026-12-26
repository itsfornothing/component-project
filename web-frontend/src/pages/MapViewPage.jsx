import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { MapContainer, TileLayer, Marker, Popup } from 'react-leaflet';
import { divIcon } from 'leaflet';
import { MapPinIcon } from '@heroicons/react/24/outline';
import api from '../services/api.js';
import { apiErrorMessage } from '../utils/apiError.js';
import { statusLabel } from '../utils/statusLabel.js';
import StatusBadge from '../components/StatusBadge.jsx';
import PageHeader from '../components/ui/PageHeader.jsx';
import Card from '../components/ui/Card.jsx';
import EmptyState from '../components/ui/EmptyState.jsx';
import ErrorState from '../components/ui/ErrorState.jsx';
import { DEFAULT_MAP_CENTER, DEFAULT_MAP_ZOOM } from '../utils/serviceArea.js';
import '../leaflet-setup.js';

export const MARKER_STATUS_CLASS = {
  Submitted: 'marker-status-submitted',
  Assigned: 'marker-status-assigned',
  InProgress: 'marker-status-inprogress',
  Resolved: 'marker-status-resolved',
  Rejected: 'marker-status-rejected',
};

const STATUS_LEGEND = [
  { status: 'Submitted', dot: 'bg-status-Submitted-dot' },
  { status: 'Assigned', dot: 'bg-status-Assigned-dot' },
  { status: 'InProgress', dot: 'bg-status-InProgress-dot' },
  { status: 'Resolved', dot: 'bg-status-Resolved-dot' },
  { status: 'Rejected', dot: 'bg-status-Rejected-dot' },
];

/**
 * Build a status-specific Leaflet divIcon. Each status gets its own CSS class
 * so markers are colour-coded on the map.
 */
export function createStatusMarkerIcon(status) {
  const statusClass = MARKER_STATUS_CLASS[status] || 'marker-status-default';
  return divIcon({
    className: `map-marker ${statusClass}`,
    html: '<span class="map-marker__dot"></span>',
    iconSize: [18, 18],
    iconAnchor: [9, 9],
    popupAnchor: [0, -9],
  });
}

export default function MapViewPage() {
  const [markers, setMarkers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const loadMarkers = useCallback(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    api
      .get('/api/geo/markers')
      .then((res) => {
        if (cancelled) return;
        const data = res.data;
        setMarkers(Array.isArray(data) ? data : (data.markers ?? []));
      })
      .catch((err) => {
        if (cancelled) return;
        setMarkers([]);
        setError(apiErrorMessage(err, 'Failed to load map markers.'));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => loadMarkers(), [loadMarkers]);

  const markerIcons = useMemo(() => {
    const icons = {};
    for (const marker of markers) {
      if (!icons[marker.status]) {
        icons[marker.status] = createStatusMarkerIcon(marker.status);
      }
    }
    return icons;
  }, [markers]);

  const reportCount = markers.length;

  return (
    <div className="mx-auto w-full max-w-6xl">
      <PageHeader
        title="Public map"
        description="See reports across the city and how they are progressing."
      />

      {error && (
        <ErrorState
          title="Couldn’t load the map"
          message={error}
          onRetry={loadMarkers}
          className="mb-4"
        />
      )}

      {!loading && !error && reportCount === 0 && (
        <EmptyState
          icon={MapPinIcon}
          title="No reports on the map yet"
          description="Reports appear here as soon as citizens submit them. Check back later, or follow your own reports from your home page."
          className="mb-4"
        />
      )}

      <Card className="mb-4 p-4">
        <ul
          aria-label="Map status legend"
          className="m-0 flex list-none flex-wrap gap-x-5 gap-y-2 p-0 text-sm text-ink-secondary"
        >
          {STATUS_LEGEND.map((item) => (
            <li key={item.status} className="flex items-center gap-2">
              <span
                className={`h-2.5 w-2.5 shrink-0 rounded-full ${item.dot}`}
                aria-hidden="true"
              />
              {statusLabel(item.status)}
            </li>
          ))}
        </ul>
      </Card>

      <div className="relative overflow-hidden rounded-card border border-line bg-surface">
        <Card className="map-overlay absolute right-4 top-4 z-[500] p-3">
          <p
            role="status"
            aria-live="polite"
            className="m-0 text-sm font-medium text-ink"
          >
            {loading
              ? 'Loading reports…'
              : `${reportCount} ${reportCount === 1 ? 'report' : 'reports'} on the map`}
          </p>
        </Card>

        <MapContainer
          center={DEFAULT_MAP_CENTER}
          zoom={DEFAULT_MAP_ZOOM}
          className="h-[calc(100vh-320px)] min-h-[420px] w-full"
        >
          <TileLayer
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            attribution="&copy; OpenStreetMap contributors"
          />
          {markers.map((marker) => (
            <Marker
              key={marker.reportId}
              position={[marker.latitude, marker.longitude]}
              icon={markerIcons[marker.status] || createStatusMarkerIcon(marker.status)}
            >
              <Popup>
                <div className="map-popup flex flex-col gap-1.5">
                  <StatusBadge status={marker.status} />
                  <p className="m-0 text-sm text-ink-secondary">
                    {marker.category ?? 'Category unavailable'}
                  </p>
                  <Link
                    to={`/reports/${marker.reportId}`}
                    className="text-sm font-semibold text-brand underline-offset-2 hover:text-brand-hover hover:underline"
                  >
                    View report
                  </Link>
                </div>
              </Popup>
            </Marker>
          ))}
        </MapContainer>
      </div>
    </div>
  );
}
