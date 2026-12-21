import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { MapContainer, Marker, Popup, TileLayer } from 'react-leaflet';
import { divIcon } from 'leaflet';
import api from '../services/api.js';
import StatusBadge from '../components/StatusBadge.jsx';
import '../leaflet-setup.js';

// FR-UI-03 / Req 21.2: map markers coloured by report status with popup links.
export const MARKER_STATUS_CLASS = {
  Submitted: 'marker-status-submitted',
  Assigned: 'marker-status-assigned',
  InProgress: 'marker-status-inprogress',
  Resolved: 'marker-status-resolved',
  Rejected: 'marker-status-rejected',
};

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

const DEFAULT_CENTER = [9.032, 38.7469];
const DEFAULT_ZOOM = 12;

export default function MapViewPage() {
  const [markers, setMarkers] = useState([]);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    setError(null);

    api
      .get('/api/geo/markers')
      .then((res) => {
        if (cancelled) return;
        const data = res?.data;
        setMarkers(Array.isArray(data) ? data : data?.markers ?? []);
      })
      .catch(() => {
        if (!cancelled) setError('Failed to load map markers.');
      });

    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="map-view-page relative">
      <div className="map-overlay glass absolute left-4 top-4 z-[1000] rounded-2xl px-5 py-4 shadow-panel">
        <h1 className="text-lg font-semibold text-ink-primary">Public Map</h1>
        <p className="text-sm text-ink-secondary">{markers.length} reports</p>
      </div>

      {error && (
        <p
          role="alert"
          className="absolute left-1/2 top-4 z-[1000] -translate-x-1/2 rounded-xl bg-status-Rejected-bg px-4 py-2 text-sm text-status-Rejected-text"
        >
          {error}
        </p>
      )}

      <MapContainer
        center={DEFAULT_CENTER}
        zoom={DEFAULT_ZOOM}
        style={{ height: '70vh', minHeight: 420, width: '100%' }}
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        {markers.map((marker, index) => (
          <Marker
            key={marker.reportId ?? `${marker.latitude}-${marker.longitude}-${index}`}
            position={[marker.latitude, marker.longitude]}
            icon={createStatusMarkerIcon(marker.status)}
          >
            <Popup>
              <div className="map-popup">
                <StatusBadge status={marker.status} />
                <p>{marker.category ?? 'Category unavailable'}</p>
                <Link to={`/reports/${marker.reportId}`}>View report</Link>
              </div>
            </Popup>
          </Marker>
        ))}
      </MapContainer>
    </div>
  );
}
