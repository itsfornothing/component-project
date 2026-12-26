import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { MapContainer, TileLayer, Marker, useMapEvents } from 'react-leaflet';
import { ExclamationTriangleIcon } from '@heroicons/react/24/outline';
import api from '../services/api.js';
import { apiErrorMessage } from '../utils/apiError.js';
import CtaButton from '../components/CtaButton.jsx';
import PageHeader from '../components/ui/PageHeader.jsx';
import Card from '../components/ui/Card.jsx';
import Input from '../components/ui/Input.jsx';
import Select from '../components/ui/Select.jsx';
import Textarea from '../components/ui/Textarea.jsx';
import ErrorState from '../components/ui/ErrorState.jsx';
import { DEFAULT_MAP_CENTER, DEFAULT_MAP_ZOOM, SERVICE_AREA_NAME } from '../utils/serviceArea.js';
import '../leaflet-setup.js';

/**
 * Rendered inside MapContainer. Calls useMapEvents directly so the mock
 * in tests can capture the handlers via the module-level variable.
 */
function MapInteraction({ onLocationSelect }) {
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
  const [category, setCategory] = useState('');
  const [categories, setCategories] = useState([]);
  const [categoriesLoading, setCategoriesLoading] = useState(true);
  const [categoriesError, setCategoriesError] = useState(null);
  const [categoriesReloadKey, setCategoriesReloadKey] = useState(0);
  const [lat, setLat] = useState(null);
  const [lng, setLng] = useState(null);
  const [addressText, setAddressText] = useState('');
  const [photo, setPhoto] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  const reverseDebounceRef = useRef(null);

  // Load categories on mount and retry when requested
  useEffect(() => {
    let cancelled = false;
    setCategoriesLoading(true);
    setCategoriesError(null);
    api
      .get('/api/categories')
      .then((res) => {
        if (cancelled) return;
        const list = Array.isArray(res.data) ? res.data : (res.data.categories ?? []);
        setCategories(list);
      })
      .catch((err) => {
        if (cancelled) return;
        setCategories([]);
        setCategoriesError(apiErrorMessage(err, 'Failed to load categories.'));
      })
      .finally(() => {
        if (!cancelled) setCategoriesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [categoriesReloadKey]);

  const handleLocationSelect = useCallback((newLat, newLng) => {
    setLat(newLat);
    setLng(newLng);

    if (reverseDebounceRef.current) {
      clearTimeout(reverseDebounceRef.current);
    }

    reverseDebounceRef.current = setTimeout(() => {
      api
        .get('/api/geo/reverse', { params: { lat: newLat, lng: newLng } })
        .then((res) => {
          setAddressText(
            typeof res.data === 'string' ? res.data : (res.data.address ?? `${newLat}, ${newLng}`)
          );
        })
        .catch(() => {
          setAddressText(`${newLat}, ${newLng}`);
        });
    }, 500);
  }, []);

  useEffect(() => {
    return () => {
      if (reverseDebounceRef.current) clearTimeout(reverseDebounceRef.current);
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
    formData.append('category', category);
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
      const code = err?.response?.data?.error?.code;
      if (status === 422 && code === 'INVALID_COORDINATES') {
        setError(
          `Invalid location. Please choose a point within the service area (${SERVICE_AREA_NAME}).`
        );
      } else if (status === 503) {
        setError('Service unavailable. Please try again later.');
      } else {
        setError(apiErrorMessage(err, 'Something went wrong. Please try again.'));
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-3xl">
      <PageHeader
        title="Submit a report"
        description="Tell us what is wrong, where it is and add a photo if you have one."
      />

      <Card>
        <form onSubmit={handleSubmit} className="flex flex-col gap-5">
          <Input
            id="title"
            label="Title"
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
            placeholder="Briefly describe the problem"
          />

          <Textarea
            id="description"
            label="Description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            required
            rows={4}
            placeholder="What is happening, and how long has it been like this?"
          />

          {categoriesError && (
            <ErrorState
              title="Couldn’t load categories"
              message={categoriesError}
              onRetry={() => setCategoriesReloadKey((key) => key + 1)}
            />
          )}

          <Select
            id="category"
            label="Category"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            required
            disabled={categoriesLoading || Boolean(categoriesError)}
          >
            <option value="">
              {categoriesLoading
                ? 'Loading categories…'
                : categoriesError
                  ? 'Categories unavailable'
                  : 'Select a category…'}
            </option>
            {categories.map((cat) => (
              <option key={cat.id} value={cat.name}>
                {cat.name}
              </option>
            ))}
          </Select>

          <div className="flex flex-col gap-2">
            <p className="m-0 text-sm font-medium text-ink">
              Location{' '}
              <span className="font-normal text-ink-secondary">
                (click the map to set a point in {SERVICE_AREA_NAME})
              </span>
            </p>
            <div className="h-[350px] overflow-hidden rounded-card border border-line">
              <MapContainer
                center={DEFAULT_MAP_CENTER}
                zoom={DEFAULT_MAP_ZOOM}
                className="h-full w-full"
              >
                <TileLayer
                  url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                  attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
                />
                <MapInteraction onLocationSelect={handleLocationSelect} />
                {lat !== null && lng !== null && <Marker position={[lat, lng]} />}
              </MapContainer>
            </div>

            {lat !== null && lng !== null && (
              <p className="m-0 text-sm text-ink-secondary">
                <strong className="font-semibold text-ink">Selected:</strong>{' '}
                {addressText || `${lat.toFixed(5)}, ${lng.toFixed(5)}`}
              </p>
            )}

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

          <div className="flex flex-col gap-1.5">
            <label htmlFor="photo" className="text-sm font-medium text-ink">
              Photo <span className="font-normal text-ink-secondary">(optional)</span>
            </label>
            <input
              id="photo"
              name="photo"
              type="file"
              accept="image/jpeg,image/png"
              onChange={(e) => setPhoto(e.target.files?.[0] ?? null)}
              className="block w-full cursor-pointer rounded-control border border-line bg-surface text-sm text-ink-secondary file:mr-3 file:rounded-control file:border-0 file:bg-brand-light file:px-3 file:py-2 file:text-sm file:font-semibold file:text-brand hover:file:bg-brand/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            />
            <p className="m-0 text-xs text-ink-secondary">JPEG or PNG, one photo.</p>
          </div>

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-control border border-status-Rejected-dot/40 bg-status-Rejected-bg px-3 py-2.5 text-sm text-status-Rejected-text"
            >
              <ExclamationTriangleIcon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="m-0 text-xs text-ink-secondary">
              Your report is shared with the responsible city department.
            </p>
            <CtaButton
              label="Submit report"
              hoverLabel="Help fix your street"
              disabled={submitting}
              loading={submitting}
              className="w-full sm:w-auto"
            />
          </div>
        </form>
      </Card>
    </div>
  );
}
