import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { MapContainer, TileLayer, Marker, Popup } from 'react-leaflet';
import { divIcon } from 'leaflet';
import api from '../services/api.js';
import { apiErrorMessage } from '../utils/apiError.js';
import StatusBadge from '../components/StatusBadge.jsx';
import '../leaflet-setup.js';

const DEFAULT_CENTER = [51.505, -0.09];
const DEFAULT_ZOOM = 6;

export const MARKER_STATUS_CLASS = {
  Submitted: 'marker-status-submitted',
  Assigned: 'marker-status-assigned',
  InProgress: 'marker-status-inprogress',
  Resolved: 'marker-status-resolved',
  Rejected: 'marker-status-rejected',
};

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

  useEffect(() => {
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
        setError(apiErrorMessage(err, 'Failed to load map markers.'));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const markerIcons = useMemo(() => {
    const icons = {};
    for (const marker of markers) {
      if (!icons[marker.status]) {
        icons[marker.status] = createStatusMarkerIcon(marker.status);
      }
    }
    return icons;
  }, [markers]);

  return (
    <div className="map-page">
      <div className="map-overlay glass">
        <h1>Public Map</h1>
        <p>{markers.length} reports</p>
      </div>

      {error && (
        <p role="alert" className="error-text map-error">
          {error}
        </p>
      )}
      {loading && <p className="map-loading">Loading markers…</p>}

      <MapContainer center={DEFAULT_CENTER} zoom={DEFAULT_ZOOM} className="map-container">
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
