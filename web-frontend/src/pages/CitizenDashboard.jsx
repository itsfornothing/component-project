import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import api from '../services/api.js';
import StatusBadge from '../components/StatusBadge.jsx';
import { setRecentReports } from '../utils/recentReports.js';

export default function CitizenDashboard() {
  const [reports, setReports] = useState([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const LIMIT = 20;

  useEffect(() => {
    setLoading(true);
    setError(null);
    api
      .get('/api/reports', { params: { page, limit: LIMIT } })
      .then((res) => {
        const data = res.data;
        // GET /api/reports returns { data: [...], total, page, limit }.
        const list = Array.isArray(data) ? data : (data.data ?? data.reports ?? []);
        const next = Array.isArray(list) ? list : [];
        setReports(next);
        setRecentReports(next);
        setHasMore(next.length === LIMIT);
      })
      .catch(() => setError('Failed to load reports.'))
      .finally(() => setLoading(false));
  }, [page]);

  return (
    <div style={{ padding: '1.5rem', maxWidth: '900px', margin: '0 auto' }}>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: '1.5rem',
        }}
      >
        <h1 style={{ fontSize: '1.5rem', fontWeight: 700 }}>My Reports</h1>
        <Link
          to="/reports/new"
          style={{
            backgroundColor: '#2563EB',
            color: '#fff',
            padding: '0.5rem 1.25rem',
            borderRadius: '0.5rem',
            textDecoration: 'none',
            fontWeight: 600,
          }}
        >
          + New Report
        </Link>
      </div>

      {error && (
        <p role="alert" style={{ color: '#9F1239', marginBottom: '1rem' }}>
          {error}
        </p>
      )}

      {loading ? (
        <p>Loading…</p>
      ) : reports.length === 0 ? (
        <p style={{ color: '#6B7280' }}>No reports yet. Submit your first one!</p>
      ) : (
        <ul
          style={{
            listStyle: 'none',
            padding: 0,
            margin: 0,
            display: 'flex',
            flexDirection: 'column',
            gap: '0.75rem',
          }}
        >
          {reports.map((report) => (
            <li
              key={report.id}
              className="bg-surface-frosted glass rounded-2xl px-5 py-4 shadow-card hover:shadow-panel transition-shadow duration-150"
            >
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'flex-start',
                }}
              >
                <div>
                  <Link
                    to={`/reports/${report.id}`}
                    style={{
                      fontWeight: 600,
                      color: '#111827',
                      textDecoration: 'none',
                      fontSize: '1rem',
                    }}
                  >
                    {report.title}
                  </Link>
                  <p style={{ margin: '0.25rem 0 0', color: '#6B7280', fontSize: '0.875rem' }}>
                    {report.category} · {new Date(report.created_at).toLocaleDateString()}
                  </p>
                </div>
                <StatusBadge status={report.status} />
              </div>
            </li>
          ))}
        </ul>
      )}

      {/* Pagination */}
      {!loading && (reports.length > 0 || page > 1) && (
        <div
          style={{ display: 'flex', gap: '0.75rem', marginTop: '1.5rem', justifyContent: 'center' }}
        >
          <button
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            disabled={page === 1}
            style={{
              padding: '0.4rem 1rem',
              borderRadius: '0.4rem',
              border: '1px solid #D1D5DB',
              cursor: page === 1 ? 'default' : 'pointer',
              opacity: page === 1 ? 0.5 : 1,
            }}
          >
            Previous
          </button>
          <span style={{ lineHeight: '2rem', fontSize: '0.875rem', color: '#6B7280' }}>
            Page {page}
          </span>
          <button
            onClick={() => setPage((p) => p + 1)}
            disabled={!hasMore}
            style={{
              padding: '0.4rem 1rem',
              borderRadius: '0.4rem',
              border: '1px solid #D1D5DB',
              cursor: !hasMore ? 'default' : 'pointer',
              opacity: !hasMore ? 0.5 : 1,
            }}
          >
            Next
          </button>
        </div>
      )}
    </div>
  );
}
