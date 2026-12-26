import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { DocumentTextIcon, PlusIcon } from '@heroicons/react/24/outline';
import api from '../services/api.js';
import StatusBadge from '../components/StatusBadge.jsx';
import PageHeader from '../components/ui/PageHeader.jsx';
import Card from '../components/ui/Card.jsx';
import Button, { ButtonLink } from '../components/ui/Button.jsx';
import EmptyState from '../components/ui/EmptyState.jsx';
import ErrorState from '../components/ui/ErrorState.jsx';
import { SkeletonList } from '../components/ui/Skeleton.jsx';
import { setRecentReports } from '../utils/recentReports.js';

const LIMIT = 20;

export default function CitizenDashboard() {
  const [reports, setReports] = useState([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const loadReports = useCallback(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    api
      .get('/api/reports', { params: { page, limit: LIMIT } })
      .then((res) => {
        if (cancelled) return;
        const data = res.data;
        // GET /api/reports returns { data: [...], total, page, limit }.
        const list = Array.isArray(data) ? data : (data.data ?? data.reports ?? []);
        const next = Array.isArray(list) ? list : [];
        setReports(next);
        setRecentReports(next);
        setHasMore(next.length === LIMIT);
      })
      .catch(() => {
        if (!cancelled) setError('Failed to load reports.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [page]);

  useEffect(() => loadReports(), [loadReports]);

  return (
    <div className="mx-auto w-full max-w-4xl">
      <PageHeader
        title="My reports"
        description="Track the problems you have reported and see what happens next."
        actions={
          <ButtonLink to="/reports/new">
            <PlusIcon className="h-4 w-4" aria-hidden="true" />
            New report
          </ButtonLink>
        }
      />

      {error && (
        <ErrorState
          title="Couldn’t load your reports"
          message={error}
          onRetry={loadReports}
          className="mb-4"
        />
      )}

      {loading ? (
        <SkeletonList rows={3} label="Loading reports…" />
      ) : reports.length === 0 && !error ? (
        <EmptyState
          icon={DocumentTextIcon}
          title="No reports yet"
          description="Submit your first report to let the city know about a local problem and track its progress."
          action={
            <ButtonLink to="/reports/new">
              <PlusIcon className="h-4 w-4" aria-hidden="true" />
              Submit your first report
            </ButtonLink>
          }
        />
      ) : (
        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {reports.map((report) => (
            <li key={report.id}>
              <Card className="p-4 transition-colors duration-150 hover:border-brand/40">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <Link
                      to={`/reports/${report.id}`}
                      className="text-base font-semibold text-ink underline-offset-2 hover:text-brand hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2"
                    >
                      {report.title}
                    </Link>
                    <p className="mt-1 mb-0 text-sm text-ink-secondary">
                      {report.category} · {new Date(report.created_at).toLocaleDateString()}
                    </p>
                  </div>
                  <StatusBadge status={report.status} />
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}

      {/* Pagination */}
      {!loading && !error && (reports.length > 0 || page > 1) && (
        <nav
          aria-label="Report pages"
          className="mt-6 flex items-center justify-center gap-3"
        >
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            disabled={page === 1}
          >
            Previous
          </Button>
          <span className="text-sm text-ink-secondary">Page {page}</span>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setPage((p) => p + 1)}
            disabled={!hasMore}
          >
            Next
          </Button>
        </nav>
      )}
    </div>
  );
}
