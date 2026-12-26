import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { ClipboardDocumentListIcon } from '@heroicons/react/24/outline';
import api from '../services/api.js';
import { apiErrorMessage } from '../utils/apiError.js';
import StatusBadge from '../components/StatusBadge.jsx';
import PageHeader from '../components/ui/PageHeader.jsx';
import Card from '../components/ui/Card.jsx';
import Button from '../components/ui/Button.jsx';
import EmptyState from '../components/ui/EmptyState.jsx';
import ErrorState from '../components/ui/ErrorState.jsx';
import { SkeletonList } from '../components/ui/Skeleton.jsx';

const LIMIT = 20;

export default function OfficerQueuePage() {
  const [queue, setQueue] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const totalPages = Math.max(1, Math.ceil(total / LIMIT));

  const loadQueue = useCallback(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    api
      .get('/api/workflow/queue', { params: { page, limit: LIMIT } })
      .then((res) => {
        if (cancelled) return;
        const data = res.data;
        // workflow-service returns { queue, total, page, limit }
        const list = Array.isArray(data) ? data : (data.queue ?? []);
        setQueue(list);
        setTotal(typeof data?.total === 'number' ? data.total : list.length);
      })
      .catch((err) => {
        if (!cancelled) setError(apiErrorMessage(err, 'Failed to load your queue.'));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [page]);

  useEffect(() => loadQueue(), [loadQueue]);

  return (
    <div className="mx-auto w-full max-w-4xl">
      <PageHeader
        title="My queue"
        description="Reports assigned to your department, newest first."
      />

      {error && (
        <ErrorState
          title="Couldn’t load your queue"
          message={error}
          onRetry={loadQueue}
          className="mb-4"
        />
      )}

      {loading ? (
        <SkeletonList rows={3} label="Loading queue…" />
      ) : queue.length === 0 && !error ? (
        <EmptyState
          icon={ClipboardDocumentListIcon}
          title="No assigned reports"
          description="Nothing is waiting for you right now. Check back after an administrator assigns new work to your department."
        />
      ) : (
        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {queue.map((item) => (
            <li key={item.assignment_id ?? item.report_id}>
              <Card className="p-4 transition-colors duration-150 hover:border-brand/40">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <Link
                      to={`/reports/${item.report_id}`}
                      className="text-base font-semibold text-ink underline-offset-2 hover:text-brand hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2"
                    >
                      Report {item.report_id}
                    </Link>
                    <p className="mt-1 mb-0 text-sm text-ink-secondary">
                      {item.category ?? 'Uncategorised'} · Assigned{' '}
                      {item.assigned_at
                        ? new Date(item.assigned_at).toLocaleDateString()
                        : 'recently'}
                    </p>
                  </div>
                  <StatusBadge status={item.status} />
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}

      {/* Pagination */}
      {!loading && !error && (queue.length > 0 || page > 1) && (
        <nav aria-label="Queue pages" className="mt-6 flex items-center justify-center gap-3">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            disabled={page === 1}
          >
            Previous
          </Button>
          <span className="text-sm text-ink-secondary">
            Page {page} of {totalPages}
          </span>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setPage((p) => p + 1)}
            disabled={page >= totalPages}
          >
            Next
          </Button>
        </nav>
      )}
    </div>
  );
}
