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
import api from '../services/api.js';
import { apiErrorMessage } from '../utils/apiError.js';
import { statusLabel } from '../utils/statusLabel.js';
import Accordion from '../components/Accordion.jsx';
import StatusBadge from '../components/StatusBadge.jsx';

const STATUS_OPTIONS = ['Submitted', 'Assigned', 'InProgress', 'Resolved', 'Rejected'];

const PIE_COLORS = ['#2563EB', '#F97316', '#EAB308', '#22C55E', '#F43F5E', '#8B5CF6', '#14B8A6'];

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
  const [recentReports, setRecentReports] = useState([]);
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
    api
      .get('/api/analytics/reports', { params: { ...appliedFilters, page: 1, limit: 5 } })
      .then((res) => {
        if (cancelled) return;
        const data = res.data;
        const rows = Array.isArray(data) ? data : (data.rows ?? []);
        setRecentReports(Array.isArray(rows) ? rows.slice(0, 5) : []);
      })
      .catch(() => {
        if (!cancelled) setRecentReports([]);
      });
    return () => {
      cancelled = true;
    };
  }, [appliedFilters]);

  function handleApplyFilters(e) {
    e.preventDefault();
    setAppliedFilters(compactFilters(filters));
  }

  async function handleExport(format) {
    setError(null);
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
      setError(apiErrorMessage(err, `Failed to export ${format.toUpperCase()}.`));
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
    <div className="page-container analytics-page">
      <div className="analytics-page__header">
        <h1>Analytics</h1>
        <div className="analytics-page__export">
          <button type="button" onClick={() => handleExport('pdf')} disabled={exporting !== null}>
            {exporting === 'pdf' ? 'Exporting…' : 'Export PDF'}
          </button>
          <button type="button" onClick={() => handleExport('xlsx')} disabled={exporting !== null}>
            {exporting === 'xlsx' ? 'Exporting…' : 'Export XLSX'}
          </button>
        </div>
      </div>

      {/* Filters in accordion - expanded on desktop, collapsed on mobile */}
      <Accordion
        key={isDesktop ? 'filters-desktop' : 'filters-mobile'}
        title="Filters"
        defaultOpen={isDesktop}
        className="glass rounded-2xl shadow-panel mb-6"
      >
        <form
          onSubmit={handleApplyFilters}
          className="analytics-filters"
          aria-label="Analytics filters"
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
            gap: '1rem',
          }}
        >
          <label>
            From
            <input
              type="date"
              aria-label="From date"
              value={filters.from}
              onChange={(e) => setFilters((f) => ({ ...f, from: e.target.value }))}
            />
          </label>
          <label>
            To
            <input
              type="date"
              aria-label="To date"
              value={filters.to}
              onChange={(e) => setFilters((f) => ({ ...f, to: e.target.value }))}
            />
          </label>
          <label>
            Category
            <input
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
          </label>
          <label>
            Department
            <select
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
            </select>
          </label>
          <label>
            Status
            <select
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
            </select>
          </label>
          <button type="submit" style={{ gridColumn: '1 / -1', justifySelf: 'start' }}>
            Apply Filters
          </button>
        </form>
      </Accordion>

      {error && (
        <p role="alert" className="error-text">
          {error}
        </p>
      )}

      {loading ? (
        <p>Loading…</p>
      ) : (
        summary && (
          <>
            <section className="summary-cards" aria-label="Analytics summary">
              <div className="summary-card bg-surface-frosted glass rounded-2xl px-5 py-4 shadow-card hover:shadow-panel transition-shadow duration-150">
                <span className="summary-card__label">Total reports</span>
                <strong className="summary-card__value">{totalReports}</strong>
              </div>
              <div className="summary-card bg-surface-frosted glass rounded-2xl px-5 py-4 shadow-card hover:shadow-panel transition-shadow duration-150">
                <span className="summary-card__label">Resolved</span>
                <strong className="summary-card__value">{resolvedCount}</strong>
              </div>
              <div className="summary-card bg-surface-frosted glass rounded-2xl px-5 py-4 shadow-card hover:shadow-panel transition-shadow duration-150">
                <span className="summary-card__label">Avg resolution time</span>
                <strong className="summary-card__value">{avgResolution}</strong>
              </div>
              <div className="summary-card bg-surface-frosted glass rounded-2xl px-5 py-4 shadow-card hover:shadow-panel transition-shadow duration-150">
                <span className="summary-card__label">Departments</span>
                <strong className="summary-card__value">{departmentCount}</strong>
              </div>
            </section>

            <section className="analytics-charts">
              <div className="analytics-chart glass rounded-2xl px-5 py-4 shadow-card">
                <h2>Reports by status</h2>
                <ResponsiveContainer width="100%" height={280}>
                  <BarChart data={statusData}>
                    <XAxis dataKey="status" />
                    <YAxis allowDecimals={false} />
                    <Tooltip />
                    <Bar dataKey="count" fill="#2563EB" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <div className="analytics-chart glass rounded-2xl px-5 py-4 shadow-card">
                <h2>Reports by category</h2>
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
              </div>
            </section>

            <section
              className="mt-6 glass rounded-2xl px-5 py-4 shadow-card"
              aria-label="Analytics report list"
            >
              <h2 className="text-base font-semibold mb-3">Recent reports</h2>
              {recentReports.length === 0 ? (
                <p className="text-sm text-ink-muted">No reports match the current filters.</p>
              ) : (
                <ul className="list-none p-0 m-0 flex flex-col gap-2">
                  {recentReports.map((row) => (
                    <li
                      key={row.reportId ?? row.id}
                      className="flex items-center justify-between gap-3 bg-surface-frosted glass rounded-2xl px-5 py-4 shadow-card hover:shadow-panel transition-shadow duration-150"
                    >
                      <div className="min-w-0">
                        <span className="font-medium text-ink-primary">
                          {row.title ?? `Report ${row.reportId ?? row.id}`}
                        </span>
                        <p className="text-xs text-ink-secondary m-0">
                          {row.category ?? 'Uncategorised'}
                        </p>
                      </div>
                      <StatusBadge status={row.status} />
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )
      )}
    </div>
  );
}
