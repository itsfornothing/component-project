import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import api from '../services/api.js';
import { apiErrorMessage } from '../utils/apiError.js';
import StatusBadge from '../components/StatusBadge.jsx';

export default function OfficerQueuePage() {
  const [queue, setQueue] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const LIMIT = 20;
  const totalPages = Math.max(1, Math.ceil(total / LIMIT));

  useEffect(() => {
    setLoading(true);
    setError(null);
    api
      .get('/api/workflow/queue', { params: { page, limit: LIMIT } })
      .then((res) => {
        const data = res.data;
        // workflow-service returns { queue, total, page, limit }
        const list = Array.isArray(data) ? data : (data.queue ?? []);
        setQueue(list);
        setTotal(typeof data?.total === 'number' ? data.total : list.length);
      })
      .catch((err) => setError(apiErrorMessage(err, 'Failed to load your queue.')))
      .finally(() => setLoading(false));
  }, [page]);

  return (
    <div style={{ padding: '1.5rem', maxWidth: '900px', margin: '0 auto' }}>
      <h1 style={{ fontSize: '1.5rem', fontWeight: 700, marginBottom: '1.5rem' }}>My Queue</h1>

      {error && (
        <p role="alert" style={{ color: '#9F1239', marginBottom: '1rem' }}>
          {error}
        </p>
      )}

      {loading ? (
        <p>Loading…</p>
      ) : queue.length === 0 ? (
        <p style={{ color: '#6B7280' }}>No assigned reports in your queue right now.</p>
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
          {queue.map((item) => (
            <li
              key={item.assignment_id ?? item.report_id}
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
                    to={`/reports/${item.report_id}`}
                    style={{
                      fontWeight: 600,
                      color: '#111827',
                      textDecoration: 'none',
                      fontSize: '1rem',
                    }}
                  >
                    Report {item.report_id}
                  </Link>
                  <p style={{ margin: '0.25rem 0 0', color: '#6B7280', fontSize: '0.875rem' }}>
                    {item.category ?? 'Uncategorised'} · Assigned{' '}
                    {item.assigned_at
                      ? new Date(item.assigned_at).toLocaleDateString()
                      : 'recently'}
                  </p>
                </div>
                <StatusBadge status={item.status} />
              </div>
            </li>
          ))}
        </ul>
      )}

      {/* Pagination */}
      {!loading && (queue.length > 0 || page > 1) && (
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
            Page {page} of {totalPages}
          </span>
          <button
            onClick={() => setPage((p) => p + 1)}
            disabled={page >= totalPages}
            style={{
              padding: '0.4rem 1rem',
              borderRadius: '0.4rem',
              border: '1px solid #D1D5DB',
              cursor: page >= totalPages ? 'default' : 'pointer',
              opacity: page >= totalPages ? 0.5 : 1,
            }}
          >
            Next
          </button>
        </div>
      )}
    </div>
  );
}
