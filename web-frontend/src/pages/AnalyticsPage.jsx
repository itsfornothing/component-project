import React, { useCallback, useEffect, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
  PieChart,
  Pie,
  Cell,
} from 'recharts';
import { ArrowDownTrayIcon, DocumentTextIcon } from '@heroicons/react/24/outline';
import api from '../services/api.js';
import { apiErrorMessage } from '../utils/apiError.js';
import { statusLabel } from '../utils/statusLabel.js';
import Accordion from '../components/Accordion.jsx';
import StatusBadge from '../components/StatusBadge.jsx';
import PageHeader from '../components/ui/PageHeader.jsx';
import Card from '../components/ui/Card.jsx';
import Button from '../components/ui/Button.jsx';
import Input from '../components/ui/Input.jsx';
import Select from '../components/ui/Select.jsx';
import EmptyState from '../components/ui/EmptyState.jsx';
import ErrorState from '../components/ui/ErrorState.jsx';
import Skeleton from '../components/ui/Skeleton.jsx';

const STATUS_OPTIONS = ['Submitted', 'Assigned', 'InProgress', 'Resolved', 'Rejected'];

const PIE_COLORS = ['#0B5D66', '#2B7A83', '#5C9AA0', '#8FB8B4', '#3978A8', '#526168', '#7B61AD'];

const EMPTY_FILTERS = {
  from: '',
  to: '',
  category: '',
  departmentId: '',
  status: '',
};

/** Extract a filename from a Content-Disposition header. */
export function filenameFromDisposition(header, fallback = 'export') {
  if (!header) return fallback;
  const match = /filename\*=UTF-8''([^;]+)/i.exec(header) || /filename="?([^";]+)"?/i.exec(header);
  if (!match || !match[1]) return fallback;
  try {
    return decodeURIComponent(match[1].trim());
  } catch {
    return match[1].trim();
  }
}

function compactFilters(filters) {
  const params = {};
  for (const [key, value] of Object.entries(filters)) {
    if (value !== '' && value !== null && value !== undefined) {
      params[key] = value;
    }
  }
  return params;
}

export default function AnalyticsPage() {
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [appliedFilters, setAppliedFilters] = useState({});
  const [summary, setSummary] = useState(null);
  const [departments, setDepartments] = useState([]);
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [exporting, setExporting] = useState(null);
  const [exportError, setExportError] = useState(null);
  const [recentReports, setRecentReports] = useState([]);
  const [recentLoading, setRecentLoading] = useState(true);
  const [recentError, setRecentError] = useState(null);
  const [recentReloadKey, setRecentReloadKey] = useState(0);
  const [isDesktop, setIsDesktop] = useState(
    () => typeof window !== 'undefined' && window.innerWidth >= 1024
  );

  useEffect(() => {
    const handleResize = () => setIsDesktop(window.innerWidth >= 1024);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    api
      .get('/api/departments')
      .then((res) => {
        const data = res.data;
        setDepartments(Array.isArray(data) ? data : (data.departments ?? []));
      })
      .catch(() => setDepartments([]));
    api
      .get('/api/categories')
      .then((res) => {
        const data = res.data;
        setCategories(Array.isArray(data) ? data : (data.categories ?? []));
      })
      .catch(() => setCategories([]));
  }, []);

  const loadSummary = useCallback((params) => {
    setLoading(true);
    setError(null);
    api
      .get('/api/analytics/summary', { params })
      .then((res) => setSummary(res.data))
      .catch((err) => setError(apiErrorMessage(err, 'Failed to load analytics summary.')))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    loadSummary(appliedFilters);
  }, [loadSummary, appliedFilters]);

  // Recent report facts for the analytics list with status badges.
  useEffect(() => {
    let cancelled = false;
    setRecentLoading(true);
    setRecentError(null);
    api
      .get('/api/analytics/reports', { params: { ...appliedFilters, page: 1, limit: 5 } })
      .then((res) => {
        if (cancelled) return;
        const data = res.data;
        const rows = Array.isArray(data) ? data : (data.rows ?? []);
        setRecentReports(Array.isArray(rows) ? rows.slice(0, 5) : []);
      })
      .catch((err) => {
        if (cancelled) return;
        setRecentReports([]);
        setRecentError(apiErrorMessage(err, 'Failed to load recent reports.'));
      })
      .finally(() => {
        if (!cancelled) setRecentLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [appliedFilters, recentReloadKey]);

  function handleApplyFilters(e) {
    e.preventDefault();
    setAppliedFilters(compactFilters(filters));
  }

  async function handleExport(format) {
    setExportError(null);
    setExporting(format);
    try {
      const res = await api.get('/api/analytics/export', {
        params: { ...appliedFilters, format },
        responseType: 'blob',
      });
      const disposition =
        (res.headers &&
          (res.headers['content-disposition'] || res.headers['Content-Disposition'])) ||
        '';
      const filename = filenameFromDisposition(disposition, `export.${format}`);
      const blob = res.data instanceof Blob ? res.data : new Blob([res.data]);
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = filename;
      anchor.style.display = 'none';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(objectUrl);
    } catch (err) {
      setExportError({
        format,
        message: apiErrorMessage(err, `Failed to export ${format.toUpperCase()}.`),
      });
    } finally {
      setExporting(null);
    }
  }

  const statusData = (summary?.byStatus ?? []).map((entry) => ({
    status: statusLabel(entry.status),
    count: Number(entry.count) || 0,
  }));

  const categoryData = (summary?.byCategory ?? []).map((entry) => ({
    category: entry.category ?? 'Uncategorised',
    count: Number(entry.count) || 0,
  }));

  const totalReports = statusData.reduce((sum, entry) => sum + entry.count, 0);
  const resolvedCount =
    (summary?.byStatus ?? []).find((entry) => entry.status === 'Resolved')?.count ?? 0;
  const avgResolution =
    summary && summary.avgResolutionHours !== null && summary.avgResolutionHours !== undefined
      ? `${Number(summary.avgResolutionHours).toFixed(1)} h`
      : '—';
  const departmentCount = summary?.byDepartment?.length ?? 0;

  return (
    <div className="mx-auto w-full max-w-6xl">
      <PageHeader
        title="Analytics"
        description="Understand report volumes, resolution times and where work is concentrated."
        actions={
          <>
            <Button
              onClick={() => handleExport('pdf')}
              disabled={exporting !== null}
              loading={exporting === 'pdf'}
            >
              <ArrowDownTrayIcon className="h-4 w-4" aria-hidden="true" />
              {exporting === 'pdf' ? 'Exporting…' : 'Export PDF'}
            </Button>
            <Button
              variant="secondary"
              onClick={() => handleExport('xlsx')}
              disabled={exporting !== null}
              loading={exporting === 'xlsx'}
            >
              <ArrowDownTrayIcon className="h-4 w-4" aria-hidden="true" />
              {exporting === 'xlsx' ? 'Exporting…' : 'Export XLSX'}
            </Button>
          </>
        }
      />

      {exportError && (
        <ErrorState
          title={`Couldn’t export ${exportError.format.toUpperCase()}`}
          message={exportError.message}
          onRetry={() => handleExport(exportError.format)}
          className="mb-6"
        />
      )}

      {/* Filters in a solid card accordion - expanded on desktop, collapsed on mobile */}
      <Card className="mb-6 p-0">
        <Accordion
          key={isDesktop ? 'filters-desktop' : 'filters-mobile'}
          title="Filters"
          defaultOpen={isDesktop}
        >
          <form
            onSubmit={handleApplyFilters}
            className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3"
            aria-label="Analytics filters"
          >
            <Input
              id="analytics-from"
              label="From"
              type="date"
              aria-label="From date"
              value={filters.from}
              onChange={(e) => setFilters((f) => ({ ...f, from: e.target.value }))}
            />
            <Input
              id="analytics-to"
              label="To"
              type="date"
              aria-label="To date"
              value={filters.to}
              onChange={(e) => setFilters((f) => ({ ...f, to: e.target.value }))}
            />
            <div>
              <Input
                id="analytics-category"
                label="Category"
                type="text"
                list="analytics-category-options"
                aria-label="Category filter"
                value={filters.category}
                onChange={(e) => setFilters((f) => ({ ...f, category: e.target.value }))}
              />
              <datalist id="analytics-category-options">
                {categories.map((category) => (
                  <option key={category.id ?? category.name} value={category.name} />
                ))}
              </datalist>
            </div>
            <Select
              id="analytics-department"
              label="Department"
              aria-label="Department filter"
              value={filters.departmentId}
              onChange={(e) => setFilters((f) => ({ ...f, departmentId: e.target.value }))}
            >
              <option value="">All departments</option>
              {departments.map((department) => (
                <option key={department.id} value={department.id}>
                  {department.name}
                </option>
              ))}
            </Select>
            <Select
              id="analytics-status"
              label="Status"
              aria-label="Status filter"
              value={filters.status}
              onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value }))}
            >
              <option value="">All statuses</option>
              {STATUS_OPTIONS.map((status) => (
                <option key={status} value={status}>
                  {statusLabel(status)}
                </option>
              ))}
            </Select>
            <div className="flex items-end">
              <Button type="submit" variant="secondary">
                Apply Filters
              </Button>
            </div>
          </form>
        </Accordion>
      </Card>

      {error && (
        <ErrorState
          title="Couldn’t load analytics"
          message={error}
          onRetry={() => loadSummary(appliedFilters)}
          className="mb-6"
        />
      )}

      {loading ? (
        <div role="status" aria-live="polite">
          <span className="sr-only">Loading analytics…</span>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[0, 1, 2, 3].map((item) => (
              <Skeleton key={item} className="h-24 w-full rounded-card" />
            ))}
          </div>
        </div>
      ) : (
        summary && (
          <>
            <section
              aria-label="Analytics summary"
              className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4"
            >
              <Card className="summary-card p-5">
                <span className="summary-card__label block text-sm text-ink-secondary">
                  Total reports
                </span>
                <strong className="summary-card__value mt-1 block text-2xl font-bold text-ink">
                  {totalReports}
                </strong>
              </Card>
              <Card className="summary-card p-5">
                <span className="summary-card__label block text-sm text-ink-secondary">
                  Resolved
                </span>
                <strong className="summary-card__value mt-1 block text-2xl font-bold text-ink">
                  {resolvedCount}
                </strong>
              </Card>
              <Card className="summary-card p-5">
                <span className="summary-card__label block text-sm text-ink-secondary">
                  Avg resolution time
                </span>
                <strong className="summary-card__value mt-1 block text-2xl font-bold text-ink">
                  {avgResolution}
                </strong>
              </Card>
              <Card className="summary-card p-5">
                <span className="summary-card__label block text-sm text-ink-secondary">
                  Departments
                </span>
                <strong className="summary-card__value mt-1 block text-2xl font-bold text-ink">
                  {departmentCount}
                </strong>
              </Card>
            </section>

            <section className="mt-6 grid grid-cols-1 gap-5 lg:grid-cols-2">
              <Card className="analytics-chart p-5">
                <h2 className="mb-3 mt-0 text-base font-semibold text-ink">Reports by status</h2>
                <ResponsiveContainer width="100%" height={280}>
                  <BarChart data={statusData}>
                    <XAxis dataKey="status" />
                    <YAxis allowDecimals={false} />
                    <Tooltip />
                    <Bar dataKey="count" fill="#0B5D66" />
                  </BarChart>
                </ResponsiveContainer>
              </Card>
              <Card className="analytics-chart p-5">
                <h2 className="mb-3 mt-0 text-base font-semibold text-ink">Reports by category</h2>
                <ResponsiveContainer width="100%" height={280}>
                  <PieChart>
                    <Pie
                      data={categoryData}
                      dataKey="count"
                      nameKey="category"
                      outerRadius={90}
                      label
                    >
                      {categoryData.map((entry, index) => (
                        <Cell key={entry.category} fill={PIE_COLORS[index % PIE_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip />
                    <Legend />
                  </PieChart>
                </ResponsiveContainer>
              </Card>
            </section>

            <Card as="section" aria-label="Analytics report list" className="mt-6 p-5">
              <h2 className="mb-3 mt-0 text-base font-semibold text-ink">Recent reports</h2>
              {recentError ? (
                <ErrorState
                  title="Couldn’t load recent reports"
                  message={recentError}
                  onRetry={() => setRecentReloadKey((value) => value + 1)}
                />
              ) : recentLoading ? (
                <div role="status" aria-live="polite" className="flex flex-col gap-3">
                  <span className="sr-only">Loading recent reports…</span>
                  <Skeleton className="h-10 w-full" />
                  <Skeleton className="h-10 w-full" />
                </div>
              ) : recentReports.length === 0 ? (
                <EmptyState
                  icon={DocumentTextIcon}
                  title="No reports match these filters"
                  description="Adjust the filters above to widen the date range or status, then apply them again."
                />
              ) : (
                <ul className="m-0 flex list-none flex-col p-0">
                  {recentReports.map((row) => (
                    <li
                      key={row.reportId ?? row.id}
                      className="flex items-center justify-between gap-3 border-b border-line py-3 first:pt-0 last:border-b-0 last:pb-0"
                    >
                      <div className="min-w-0">
                        <span className="text-sm font-medium text-ink">
                          {row.title ?? `Report ${row.reportId ?? row.id}`}
                        </span>
                        <p className="m-0 mt-0.5 text-xs text-ink-secondary">
                          {row.category ?? 'Uncategorised'}
                        </p>
                      </div>
                      <StatusBadge status={row.status} />
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </>
        )
      )}
    </div>
  );
}
