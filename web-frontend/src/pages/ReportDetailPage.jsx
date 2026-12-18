import React, { useState, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import api from '../services/api.js';
import { useAuthedImage } from '../hooks/useAuthedImage.js';
import { statusLabel } from '../utils/statusLabel.js';

const STATUS_COLORS = {
  Submitted: { bg: '#EFF6FF', text: '#1D4ED8' },
  Assigned: { bg: '#FFF7ED', text: '#C2410C' },
  InProgress: { bg: '#FEFCE8', text: '#854D0E' },
  Resolved: { bg: '#F0FDF4', text: '#166534' },
  Rejected: { bg: '#FFF1F2', text: '#9F1239' },
};

function StatusBadge({ status }) {
  const colors = STATUS_COLORS[status] || { bg: '#F3F4F6', text: '#374151' };
  return (
    <span
      style={{
        backgroundColor: colors.bg,
        color: colors.text,
        padding: '2px 10px',
        borderRadius: '9999px',
        fontSize: '0.75rem',
        fontWeight: 600,
      }}
    >
      {statusLabel(status)}
    </span>
  );
}

function HistoryTimeline({ history }) {
  if (!history || history.length === 0) {
    return (
      <p style={{ color: '#6B7280', fontSize: '0.875rem' }}>No status changes recorded yet.</p>
    );
  }

  return (
    <ol style={{ listStyle: 'none', padding: 0, margin: 0, borderLeft: '2px solid #E5E7EB' }}>
      {history.map((entry) => (
        <li
          key={entry.id}
          style={{ paddingLeft: '1rem', paddingBottom: '1rem', position: 'relative' }}
        >
          <span
            style={{
              position: 'absolute',
              left: '-6px',
              top: '4px',
              width: '10px',
              height: '10px',
              borderRadius: '50%',
              backgroundColor: '#2563EB',
              border: '2px solid #fff',
            }}
          />
          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
            <StatusBadge status={entry.from_status} />
            <span style={{ color: '#9CA3AF', fontSize: '0.875rem' }}>→</span>
            <StatusBadge status={entry.to_status} />
          </div>
          {entry.note && (
            <p style={{ margin: '0.25rem 0 0', fontSize: '0.875rem', color: '#374151' }}>
              {entry.note}
            </p>
          )}
          <p style={{ margin: '0.2rem 0 0', fontSize: '0.75rem', color: '#9CA3AF' }}>
            {new Date(entry.changed_at).toLocaleString()}
          </p>
        </li>
      ))}
    </ol>
  );
}

export default function ReportDetailPage() {
  const { id } = useParams();
  const [report, setReport] = useState(null);
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState(null);

  const photoUrl = report?.photo_path
    ? `${import.meta.env.VITE_API_BASE_URL ?? ''}/api/reports/${id}/photo`
    : null;
  const { src: photoSrc, loading: photoLoading } = useAuthedImage(photoUrl);

  useEffect(() => {
    setLoading(true);
    setNotFound(false);
    setError(null);

    Promise.all([api.get(`/api/reports/${id}`), api.get(`/api/workflow/reports/${id}/history`)])
      .then(([reportRes, historyRes]) => {
        setReport(reportRes.data);
        const h = Array.isArray(historyRes.data)
          ? historyRes.data
          : (historyRes.data.history ?? []);
        setHistory(h);
      })
      .catch((err) => {
        const status = err?.response?.status;
        if (status === 404 || status === 403) {
          setNotFound(true);
        } else {
          setError('Failed to load report. Please try again.');
        }
      })
      .finally(() => setLoading(false));
  }, [id]);

  if (loading) {
    return <p style={{ padding: '2rem' }}>Loading…</p>;
  }

  if (notFound) {
    return (
      <div style={{ padding: '2rem', textAlign: 'center' }}>
        <h2 style={{ fontSize: '1.25rem', fontWeight: 700, marginBottom: '0.5rem' }}>
          Report not found or not accessible.
        </h2>
        <p style={{ color: '#6B7280' }}>
          The report you requested does not exist or you do not have permission to view it.
        </p>
        <Link to="/dashboard" style={{ color: '#2563EB' }}>
          Back to Dashboard
        </Link>
      </div>
    );
  }

  if (error) {
    return (
      <p role="alert" style={{ padding: '2rem', color: '#9F1239' }}>
        {error}
      </p>
    );
  }

  return (
    <div style={{ padding: '1.5rem', maxWidth: '900px', margin: '0 auto' }}>
      {/* Header */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'flex-start',
          marginBottom: '1rem',
        }}
      >
        <h1 style={{ fontSize: '1.5rem', fontWeight: 700, margin: 0 }}>{report.title}</h1>
        <StatusBadge status={report.status} />
      </div>

      <p style={{ color: '#6B7280', fontSize: '0.875rem', marginBottom: '1.5rem' }}>
        {report.category} · Submitted {new Date(report.created_at).toLocaleDateString()}
        {report.address_text && ` · ${report.address_text}`}
      </p>

      {/* Description */}
      <section style={{ marginBottom: '2rem' }}>
        <h2 style={{ fontSize: '1rem', fontWeight: 600, marginBottom: '0.5rem' }}>Description</h2>
        <p style={{ color: '#374151', lineHeight: '1.6' }}>{report.description}</p>
      </section>

      {/* Photo */}
      {report.photo_path && (
        <section style={{ marginBottom: '2rem' }}>
          <h2 style={{ fontSize: '1rem', fontWeight: 600, marginBottom: '0.5rem' }}>Photo</h2>
          {photoLoading ? (
            <p style={{ color: '#9CA3AF', fontSize: '0.875rem' }}>Loading photo…</p>
          ) : photoSrc ? (
            <img
              src={photoSrc}
              alt="Report photo"
              style={{ maxWidth: '100%', borderRadius: '0.5rem', border: '1px solid #E5E7EB' }}
            />
          ) : (
            <p style={{ color: '#9CA3AF', fontSize: '0.875rem' }}>Photo unavailable.</p>
          )}
        </section>
      )}

      {/* Status timeline */}
      <section style={{ marginBottom: '2rem' }}>
        <h2 style={{ fontSize: '1rem', fontWeight: 600, marginBottom: '1rem' }}>Status Timeline</h2>
        <HistoryTimeline history={history} />
      </section>

      <Link to="/dashboard" style={{ color: '#2563EB', fontSize: '0.875rem' }}>
        ← Back to Dashboard
      </Link>
    </div>
  );
}
