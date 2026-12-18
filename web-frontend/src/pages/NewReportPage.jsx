import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { MapContainer, TileLayer, Marker, useMapEvents } from 'react-leaflet';
import api from '../services/api.js';
import '../leaflet-setup.js';

const DEFAULT_CENTER = [51.505, -0.09];
const DEFAULT_ZOOM = 5;

/**
 * Inner component that listens for map click events and updates the selected position.
 * Also handles the debounced reverse-geocode call when the marker is dragged/moved.
 */
function MapClickHandler({ onLocationSelect }) {
  useMapEvents({
    click(e) {
      const { lat, lng } = e.latlng;
      onLocationSelect(lat, lng);
    },
  });
  return null;
}

export default function NewReportPage() {
  const navigate = useNavigate();

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [categories, setCategories] = useState([]);
  const [lat, setLat] = useState(null);
  const [lng, setLng] = useState(null);
  const [addressText, setAddressText] = useState('');
  const [photo, setPhoto] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  // Debounce timer ref for reverse geocode
  const reverseDebounceRef = useRef(null);

  // Load categories on mount
  useEffect(() => {
    api
      .get('/api/categories')
      .then((res) => {
        const list = Array.isArray(res.data) ? res.data : res.data.categories ?? [];
        setCategories(list);
      })
      .catch(() => {
        // Non-fatal: form still usable without category list
      });
  }, []);

  // Called when map is clicked — sets marker and triggers debounced reverse geocode
  const handleLocationSelect = useCallback(
    (newLat, newLng) => {
      setLat(newLat);
      setLng(newLng);

      // Clear any pending reverse-geocode call
      if (reverseDebounceRef.current) {
        clearTimeout(reverseDebounceRef.current);
      }

      // Schedule the reverse-geocode call after 500 ms
      reverseDebounceRef.current = setTimeout(() => {
        api
          .get('/api/geo/reverse', { params: { lat: newLat, lng: newLng } })
          .then((res) => {
            setAddressText(typeof res.data === 'string' ? res.data : res.data.address ?? `${newLat}, ${newLng}`);
          })
          .catch(() => {
            setAddressText(`${newLat}, ${newLng}`);
          });
      }, 500);
    },
    []
  );

  // Cleanup debounce timer on unmount
  useEffect(() => {
    return () => {
      if (reverseDebounceRef.current) {
        clearTimeout(reverseDebounceRef.current);
      }
    };
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);

    if (lat === null || lng === null) {
      setError('Please click on the map to select a location.');
      return;
    }

    const formData = new FormData();
    formData.append('title', title);
    formData.append('description', description);
    formData.append('category', categoryId);
    formData.append('latitude', String(lat));
    formData.append('longitude', String(lng));
    if (photo) {
      formData.append('photo', photo);
    }

    setSubmitting(true);
    try {
      const res = await api.post('/api/reports', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      const reportId = res.data?.id ?? res.data?.reportId;
      navigate(reportId ? `/reports/${reportId}` : '/dashboard');
    } catch (err) {
      const status = err?.response?.status;
      if (status === 422) {
        setError('Invalid location. Please choose a point within the service area.');
      } else if (status === 503) {
        setError('Service unavailable. Please try again later.');
      } else {
        setError('Something went wrong. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div style={{ padding: '1.5rem', maxWidth: '900px', margin: '0 auto' }}>
      <h1 style={{ fontSize: '1.5rem', fontWeight: 700, marginBottom: '1.5rem' }}>Submit a Report</h1>

      <form onSubmit={handleSubmit}>
        {/* Title */}
        <div style={{ marginBottom: '1rem' }}>
          <label htmlFor="title" style={{ display: 'block', fontWeight: 600, marginBottom: '0.25rem' }}>
            Title
          </label>
          <input
            id="title"
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
            style={{ width: '100%', padding: '0.5rem', border: '1px solid #D1D5DB', borderRadius: '0.4rem', boxSizing: 'border-box' }}
          />
        </div>

        {/* Description */}
        <div style={{ marginBottom: '1rem' }}>
          <label htmlFor="description" style={{ display: 'block', fontWeight: 600, marginBottom: '0.25rem' }}>
            Description
          </label>
          <textarea
            id="description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            required
            rows={4}
            style={{ width: '100%', padding: '0.5rem', border: '1px solid #D1D5DB', borderRadius: '0.4rem', boxSizing: 'border-box', resize: 'vertical' }}
          />
        </div>

        {/* Category */}
        <div style={{ marginBottom: '1rem' }}>
          <label htmlFor="category" style={{ display: 'block', fontWeight: 600, marginBottom: '0.25rem' }}>
            Category
          </label>
          <select
            id="category"
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
            required
            style={{ width: '100%', padding: '0.5rem', border: '1px solid #D1D5DB', borderRadius: '0.4rem', boxSizing: 'border-box' }}
          >
            <option value="">Select a category…</option>
            {categories.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.name}
              </option>
            ))}
          </select>
        </div>

        {/* Map — click to set location */}
        <div style={{ marginBottom: '1rem' }}>
          <p style={{ fontWeight: 600, marginBottom: '0.5rem' }}>
            Location <span style={{ fontWeight: 400, color: '#6B7280' }}>(click the map to set)</span>
          </p>
          <div style={{ height: '350px', borderRadius: '0.5rem', overflow: 'hidden', border: '1px solid #D1D5DB' }}>
            <MapContainer
              center={DEFAULT_CENTER}
              zoom={DEFAULT_ZOOM}
              style={{ height: '100%', width: '100%' }}
            >
              <TileLayer
                url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
              />
              <MapClickHandler onLocationSelect={handleLocationSelect} />
              {lat !== null && lng !== null && (
                <Marker position={[lat, lng]} />
              )}
            </MapContainer>
          </div>

          {lat !== null && lng !== null && (
            <p style={{ marginTop: '0.5rem', fontSize: '0.875rem', color: '#374151' }}>
              <strong>Selected:</strong>{' '}
              {addressText || `${lat.toFixed(5)}, ${lng.toFixed(5)}`}
            </p>
          )}

          {/* Hidden inputs so tests can inspect and so form can be submitted */}
          <input
            type="hidden"
            name="latitude"
            aria-label="latitude"
            data-testid="latitude-input"
            value={lat ?? ''}
            readOnly
          />
          <input
            type="hidden"
            name="longitude"
            aria-label="longitude"
            data-testid="longitude-input"
            value={lng ?? ''}
            readOnly
          />
        </div>

        {/* Photo upload (optional) */}
        <div style={{ marginBottom: '1rem' }}>
          <label htmlFor="photo" style={{ display: 'block', fontWeight: 600, marginBottom: '0.25rem' }}>
            Photo <span style={{ fontWeight: 400, color: '#6B7280' }}>(optional)</span>
          </label>
          <input
            id="photo"
            name="photo"
            type="file"
            accept="image/jpeg,image/png"
            onChange={(e) => setPhoto(e.target.files?.[0] ?? null)}
            style={{ display: 'block' }}
          />
        </div>

        {/* Error message */}
        {error && (
          <p role="alert" style={{ color: '#9F1239', marginBottom: '1rem' }}>
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={submitting}
          style={{
            backgroundColor: '#2563EB',
            color: '#fff',
            padding: '0.6rem 1.5rem',
            borderRadius: '0.5rem',
            border: 'none',
            fontWeight: 600,
            cursor: submitting ? 'default' : 'pointer',
            opacity: submitting ? 0.7 : 1,
          }}
        >
          {submitting ? 'Submitting…' : 'Submit Report'}
        </button>
      </form>
    </div>
  );
}
