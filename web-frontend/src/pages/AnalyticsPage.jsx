import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import api from '../services/api.js';
import Accordion from '../components/Accordion.jsx';
import StatusBadge from '../components/StatusBadge.jsx';
import { statusLabel } from '../utils/statusLabel.js';

// FR-AN-02..04 / FR-UI-06: filters, summary cards, charts and PDF/XLSX export.
const RECENT_LIMIT = 5;

export const STATUS_OPTIONS = ['Submitted', 'Assigned', 'InProgress', 'Resolved', 'Rejected'];
export const CATEGORY_OPTIONS = [
  'Road Damage',
  'Water Interruption',
  'Uncollected Waste',
  'Broken Streetlight',
  'Blocked Drainage',
];

export const PIE_COLORS = [
  '#2563EB',
  '#22C55E',
  '#F97316',
  '#EAB308',
  '#F43F5E',
  '#8B5CF6',
  '#14B8A6',
];

function readHeader(headers, name) {
  if (!headers) return '';
  if (typeof headers.get === 'function') return headers.get(name) || '';
  return headers[name] || headers[name.toLowerCase()] || headers[name.toUpperCase()] || '';
}

export function filenameFromDisposition(header, fallback = 'export') {
  const match =
    /filename\*=UTF-8''([^;]+)/i.exec(header || '') ||
    /filename="?([^";]+)"?/i.exec(header || '');
  if (!match) return fallback;
  try {
    return decodeURIComponent(match[1].trim());
  } catch {
    return match[1].trim();
  }
}

function buildFilterParams(filters) {
  const params = {};
  if (filters.from) params.from = filters.from;
  if (filters.to) params.to = filters.to;
  if (filters.category) params.category = filters.category;
  if (filters.departmentId) params.departmentId = filters.departmentId;
  if (filters.status) params.status = filters.status;
  return params;
}

function normalizeSummary(data) {
  const byStatus = Array.isArray(data?.byStatus) ? data.byStatus : [];
  const byCategory = Array.isArray(data?.byCategory) ? data.byCategory : [];
  const byDepartment = Array.isArray(data?.byDepartment) ? data.byDepartment : [];

  const totalFromStatus = byStatus.reduce(
    (sum, item) => sum + (Number(item.count) || 0),
    0
  );
  const resolvedFromStatus =
    byStatus.find((item) => item.status === 'Resolved')?.count ?? 0;

  return {
    totalReports: data?.totalReports ?? totalFromStatus,
    resolved: data?.resolved ?? (Number(resolvedFromStatus) || 0),
    avgResolutionTime: data?.avgResolutionTime ?? data?.avgResolutionHours ?? null,
    departments: data?.departments ?? byDepartment.length,
    statusData: byStatus,
    categoryData: byCategory,
  };
}

function readReportRows(data) {
  if (Array.isArray(data)) return data;
  return data?.rows ?? data?.reports ?? [];
}

export default function AnalyticsPage() {
  const [isDesktop] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );

  const [filters, setFilters] = useState({
    from: '',
    to: '',
    category: '',
    departmentId: '',
    status: '',
  });
  const [appliedFilters, setAppliedFilters] = useState({});
  const [departments, setDepartments] = useState([]);
  const [summary, setSummary] = useState(() => normalizeSummary({}));
  const [recentReports, setRecentReports] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [exporting, setExporting] = useState(null);
  const [exportError, setExportError] = useState(null);

  useEffect(() => {
    api
      .get('/api/departments')
      .then((res) => {
        const data = res?.data;
        const list = Array.isArray(data) ? data : data?.departments ?? [];
        setDepartments(list);
      })
      .catch(() => setDepartments([]));
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    Promise.all([
      api.get('/api/analytics/summary', { params: appliedFilters }),
      api.get('/api/analytics/reports', {
        params: { ...appliedFilters, page: 1, limit: RECENT_LIMIT },
      }),
    ])
      .then(([summaryRes, reportsRes]) => {
        if (cancelled) return;
        setSummary(normalizeSummary(summaryRes?.data || {}));
        setRecentReports(readReportRows(reportsRes?.data).slice(0, RECENT_LIMIT));
      })
      .catch(() => {
        if (!cancelled) setError('Failed to load analytics.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [appliedFilters]);

  function handleFilterChange(event) {
    const { name, value } = event.target;
    setFilters((prev) => ({ ...prev, [name]: value }));
  }

  function handleApply(event) {
    event.preventDefault();
    setAppliedFilters(buildFilterParams(filters));
  }

  function handleReset() {
    const empty = { from: '', to: '', category: '', departmentId: '', status: '' };
    setFilters(empty);
    setAppliedFilters({});
  }

  const handleExport = useCallback(
    async (format) => {
      setExportError(null);
      setExporting(format);
      try {
        const response = await api.get('/api/analytics/export', {
          params: { ...appliedFilters, format },
          responseType: 'blob',
        });

        const blob = response.data;
        const disposition = readHeader(response.headers, 'content-disposition');
        const filename = filenameFromDisposition(disposition, `export.${format}`);

        const objectUrl = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = objectUrl;
        anchor.download = filename;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        URL.revokeObjectURL(objectUrl);
      } catch {
        setExportError('Export failed. Please try again.');
      } finally {
        setExporting(null);
      }
    },
    [appliedFilters]
  );

  const { totalReports, resolved, avgResolutionTime, departments: departmentCount } =
    summary;

  return (
    <div className="analytics-page mx-auto max-w-6xl space-y-6 px-4 py-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-ink-primary">Analytics</h1>
          <p className="mt-1 text-sm text-ink-secondary">
            Filtered summary of report activity.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            className="rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-hover disabled:opacity-60"
            onClick={() => handleExport('pdf')}
            disabled={exporting !== null}
          >
            {exporting === 'pdf' ? 'Exporting PDF…' : 'Export PDF'}
          </button>
          <button
            type="button"
            className="rounded-lg border border-gray-200 bg-white px-4 py-2 text-sm font-medium text-ink-primary hover:bg-gray-50 disabled:opacity-60"
            onClick={() => handleExport('xlsx')}
            disabled={exporting !== null}
          >
            {exporting === 'xlsx' ? 'Exporting Excel…' : 'Export Excel'}
          </button>
        </div>
      </div>

      <Accordion title="Filters" defaultOpen={isDesktop}>
        <form
          className="analytics-filters grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
          onSubmit={handleApply}
        >
          <div className="flex flex-col gap-1">
            <label htmlFor="analytics-from" className="text-xs font-medium text-ink-secondary">
              Date from
            </label>
            <input
              id="analytics-from"
              name="from"
              type="date"
              className="rounded-lg border border-gray-200 px-3 py-1.5 text-sm"
              value={filters.from}
              onChange={handleFilterChange}
            />
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="analytics-to" className="text-xs font-medium text-ink-secondary">
              Date to
            </label>
            <input
              id="analytics-to"
              name="to"
              type="date"
              className="rounded-lg border border-gray-200 px-3 py-1.5 text-sm"
              value={filters.to}
              onChange={handleFilterChange}
            />
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="analytics-category" className="text-xs font-medium text-ink-secondary">
              Category
            </label>
            <input
              id="analytics-category"
              name="category"
              type="text"
              list="analytics-category-options"
              placeholder="Any category"
              className="rounded-lg border border-gray-200 px-3 py-1.5 text-sm"
              value={filters.category}
              onChange={handleFilterChange}
            />
            <datalist id="analytics-category-options">
              {CATEGORY_OPTIONS.map((category) => (
                <option key={category} value={category} />
              ))}
            </datalist>
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="analytics-department" className="text-xs font-medium text-ink-secondary">
              Department
            </label>
            <select
              id="analytics-department"
              name="departmentId"
              className="rounded-lg border border-gray-200 px-3 py-1.5 text-sm"
              value={filters.departmentId}
              onChange={handleFilterChange}
            >
              <option value="">All departments</option>
              {departments.map((department) => (
                <option key={department.id} value={department.id}>
                  {department.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="analytics-status" className="text-xs font-medium text-ink-secondary">
              Status
            </label>
            <select
              id="analytics-status"
              name="status"
              className="rounded-lg border border-gray-200 px-3 py-1.5 text-sm"
              value={filters.status}
              onChange={handleFilterChange}
            >
              <option value="">All statuses</option>
              {STATUS_OPTIONS.map((status) => (
                <option key={status} value={status}>
                  {statusLabel(status)}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-end gap-2">
            <button
              type="submit"
              className="rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-hover"
            >
              Apply filters
            </button>
            <button
              type="button"
              className="rounded-lg border border-gray-200 px-4 py-2 text-sm font-medium text-ink-primary hover:bg-gray-50"
              onClick={handleReset}
            >
              Reset
            </button>
          </div>
        </form>
      </Accordion>

      {error && (
        <p
          role="alert"
          className="rounded-xl bg-status-Rejected-bg px-4 py-2 text-sm text-status-Rejected-text"
        >
          {error}
        </p>
      )}
      {exportError && (
        <p
          role="alert"
          className="rounded-xl bg-status-Rejected-bg px-4 py-2 text-sm text-status-Rejected-text"
        >
          {exportError}
        </p>
      )}

      {loading && <p className="text-sm text-ink-secondary">Loading analytics…</p>}

      <section className="summary-cards grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="summary-card bg-surface-frosted glass rounded-2xl px-5 py-4 shadow-card">
          <span className="summary-card__label text-xs font-medium uppercase tracking-wide text-ink-secondary">
            Total reports
          </span>
          <strong
            className="summary-card__value block text-2xl font-semibold text-ink-primary"
            data-testid="summary-total"
          >
            {totalReports}
          </strong>
        </div>
        <div className="summary-card bg-surface-frosted glass rounded-2xl px-5 py-4 shadow-card">
          <span className="summary-card__label text-xs font-medium uppercase tracking-wide text-ink-secondary">
            Resolved
          </span>
          <strong
            className="summary-card__value block text-2xl font-semibold text-ink-primary"
            data-testid="summary-resolved"
          >
            {resolved}
          </strong>
        </div>
        <div className="summary-card bg-surface-frosted glass rounded-2xl px-5 py-4 shadow-card">
          <span className="summary-card__label text-xs font-medium uppercase tracking-wide text-ink-secondary">
            Avg resolution time
          </span>
          <strong
            className="summary-card__value block text-2xl font-semibold text-ink-primary"
            data-testid="summary-avg"
          >
            {avgResolutionTime != null ? `${Number(avgResolutionTime).toFixed(1)} h` : '—'}
          </strong>
        </div>
        <div className="summary-card bg-surface-frosted glass rounded-2xl px-5 py-4 shadow-card">
          <span className="summary-card__label text-xs font-medium uppercase tracking-wide text-ink-secondary">
            Departments
          </span>
          <strong
            className="summary-card__value block text-2xl font-semibold text-ink-primary"
            data-testid="summary-departments"
          >
            {departmentCount}
          </strong>
        </div>
      </section>

      <section className="analytics-charts grid gap-4 lg:grid-cols-2">
        <div className="bg-surface-frosted glass rounded-2xl px-5 py-4 shadow-card">
          <h2 className="mb-3 text-sm font-semibold text-ink-primary">Reports by status</h2>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={summary.statusData}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="status" />
                <YAxis allowDecimals={false} />
                <Tooltip />
                <Bar dataKey="count" fill="#2563EB" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-surface-frosted glass rounded-2xl px-5 py-4 shadow-card">
          <h2 className="mb-3 text-sm font-semibold text-ink-primary">Reports by category</h2>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={summary.categoryData}
                  dataKey="count"
                  nameKey="category"
                  outerRadius={90}
                  label
                >
                  {summary.categoryData.map((entry, index) => (
                    <Cell
                      key={entry.category}
                      fill={PIE_COLORS[index % PIE_COLORS.length]}
                    />
                  ))}
                </Pie>
                <Tooltip />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>
      </section>

      <section className="recent-reports">
        <h2 className="mb-3 text-sm font-semibold text-ink-primary">Recent reports</h2>
        {recentReports.length === 0 ? (
          <p className="text-sm text-ink-secondary">No reports match these filters.</p>
        ) : (
          <ul
            className="recent-reports__list flex flex-col gap-3"
            data-testid="recent-reports-list"
          >
            {recentReports.map((report) => (
              <li
                key={report.reportId}
                className="recent-report-card bg-surface-frosted glass flex flex-wrap items-center justify-between gap-3 rounded-2xl px-5 py-4 shadow-card transition-shadow duration-150 hover:shadow-panel"
              >
                <div className="min-w-0">
                  <Link
                    to={`/reports/${report.reportId}`}
                    className="text-sm font-semibold text-ink-primary hover:text-brand"
                  >
                    {report.title ?? `Report ${report.reportId}`}
                  </Link>
                  <p className="mt-0.5 text-xs text-ink-secondary">
                    {report.category ?? 'Uncategorised'}
                  </p>
                </div>
                <StatusBadge status={report.status} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
