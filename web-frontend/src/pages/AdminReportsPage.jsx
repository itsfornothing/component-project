import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { DocumentTextIcon } from '@heroicons/react/24/outline';
import api from '../services/api.js';
import { apiErrorMessage } from '../utils/apiError.js';
import { statusLabel } from '../utils/statusLabel.js';
import StatusBadge from '../components/StatusBadge.jsx';
import PageHeader from '../components/ui/PageHeader.jsx';
import Card from '../components/ui/Card.jsx';
import Button, { ButtonLink } from '../components/ui/Button.jsx';
import Select from '../components/ui/Select.jsx';
import EmptyState from '../components/ui/EmptyState.jsx';
import ErrorState from '../components/ui/ErrorState.jsx';
import { SkeletonList } from '../components/ui/Skeleton.jsx';

const LIMIT = 20;
const STATUS_OPTIONS = ['Submitted', 'Assigned', 'InProgress', 'Resolved', 'Rejected'];

/**
 * Admin home: every report visible to administrators (GET /api/reports is
 * scoped to all reports for the admin role) so they can open one and assign it.
 */
export default function AdminReportsPage() {
  const [reports, setReports] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const totalPages = Math.max(1, Math.ceil(total / LIMIT));

  const loadReports = useCallback(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    const params = { page, limit: LIMIT };
    if (statusFilter) params.status = statusFilter;

    api
      .get('/api/reports', { params })
      .then((res) => {
        if (cancelled) return;
        const data = res.data;
        const list = Array.isArray(data) ? data : (data.data ?? data.reports ?? []);
        setReports(Array.isArray(list) ? list : []);
        setTotal(typeof data?.total === 'number' ? data.total : list.length);
      })
      .catch((err) => {
        if (!cancelled) setError(apiErrorMessage(err, 'Failed to load reports.'));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [page, statusFilter]);

  useEffect(() => loadReports(), [loadReports]);

  function handleStatusChange(event) {
    setStatusFilter(event.target.value);
    setPage(1);
  }

  return (
    <div className="mx-auto w-full max-w-5xl">
      <PageHeader
        title="All reports"
        description="Review reports submitted across the city and assign each one to the right department."
      />

      <Card className="mb-5 p-4">
        <Select
          id="admin-report-status"
          label="Filter by status"
          value={statusFilter}
          onChange={handleStatusChange}
          containerClassName="max-w-xs"
        >
          <option value="">All statuses</option>
          {STATUS_OPTIONS.map((status) => (
            <option key={status} value={status}>
              {statusLabel(status)}
            </option>
          ))}
        </Select>
      </Card>

      {error && (
        <ErrorState
          title="Couldn’t load reports"
          message={error}
          onRetry={loadReports}
          className="mb-5"
        />
      )}

      {loading ? (
        <SkeletonList rows={4} label="Loading reports…" />
      ) : reports.length === 0 && !error ? (
        <EmptyState
          icon={DocumentTextIcon}
          title={statusFilter ? 'No reports with this status' : 'No reports yet'}
          description={
            statusFilter
              ? 'Choose another status to see more reports, or clear the filter to review everything.'
              : 'New citizen reports will appear here as soon as they are submitted so you can assign them.'
          }
          action={
            statusFilter ? (
              <Button
                variant="secondary"
                onClick={() => {
                  setStatusFilter('');
                  setPage(1);
                }}
              >
                Clear filter
              </Button>
            ) : undefined
          }
        />
      ) : reports.length > 0 ? (
        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {reports.map((report) => (
            <li key={report.id}>
              <Card className="p-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <Link
                      to={`/reports/${report.id}`}
                      className="text-base font-semibold text-ink underline-offset-2 hover:text-brand hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2"
                    >
                      {report.title || `Report ${report.id}`}
                    </Link>
                    <p className="mb-0 mt-1 text-sm text-ink-secondary">
                      {report.category ?? 'Uncategorised'}
                      {report.created_at
                        ? ` · Submitted ${new Date(report.created_at).toLocaleDateString()}`
                        : ''}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <StatusBadge status={report.status} />
                    <ButtonLink
                      to={`/admin/assign/${report.id}`}
                      variant="secondary"
                      size="sm"
                      aria-label={`Assign report: ${report.title || report.id}`}
                    >
                      Assign
                    </ButtonLink>
                  </div>
                </div>
              </Card>
            </li>
          ))}
        </ul>
      ) : null}

      {!loading && !error && reports.length > 0 && (
        <nav aria-label="Report pages" className="mt-6 flex items-center justify-center gap-3">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setPage((current) => Math.max(1, current - 1))}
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
            onClick={() => setPage((current) => current + 1)}
            disabled={page >= totalPages}
          >
            Next
          </Button>
        </nav>
      )}
    </div>
  );
}
