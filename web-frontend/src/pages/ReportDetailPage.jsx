import React, { useState, useEffect, useCallback } from 'react';
import { useParams, Link } from 'react-router-dom';
import api from '../services/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useAuthedImage } from '../hooks/useAuthedImage.js';
import { statusLabel } from '../utils/statusLabel.js';
import { allowedTransitions, requiresNote } from '../utils/transitions.js';
import { apiErrorMessage } from '../utils/apiError.js';
import StatusBadge from '../components/StatusBadge.jsx';
import Accordion from '../components/Accordion.jsx';
import CtaButton from '../components/CtaButton.jsx';

function HistoryTimeline({ history }) {
  if (!history || history.length === 0) {
    return <p className="text-sm text-ink-secondary">No status changes recorded yet.</p>;
  }

  return (
    <ol className="list-none p-0 m-0 border-l-2 border-gray-200">
      {history.map((entry) => (
        <li key={entry.id} className="pl-4 pb-4 relative">
          <span
            aria-hidden="true"
            className="absolute -left-[6px] top-1 w-2.5 h-2.5 rounded-full bg-brand border-2 border-white"
          />
          <div className="flex gap-2 items-center flex-wrap">
            <StatusBadge status={entry.from_status} />
            <span className="text-ink-muted text-sm">→</span>
            <StatusBadge status={entry.to_status} />
          </div>
          {entry.note && <p className="mt-1 mb-0 text-sm text-gray-700">{entry.note}</p>}
          <p className="mt-0.5 mb-0 text-xs text-ink-muted">
            {new Date(entry.changed_at).toLocaleString()}
          </p>
        </li>
      ))}
    </ol>
  );
}

/**
 * Status transition form shown to officers and admins.
 * Only transitions valid from the report's current status are offered, and a
 * non-empty note is required for Resolved/Rejected (mirrors workflow-service
 * validation so obviously-invalid requests never leave the browser).
 */
function StatusTransitionForm({ reportId, currentStatus, onUpdated }) {
  const options = allowedTransitions(currentStatus);
  const [toStatus, setToStatus] = useState(options[0] ?? '');
  const [note, setNote] = useState('');
  const [noteError, setNoteError] = useState(null);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  // Reset the selected target whenever the report's status changes.
  useEffect(() => {
    setToStatus(allowedTransitions(currentStatus)[0] ?? '');
  }, [currentStatus]);

  if (options.length === 0) {
    return (
      <p className="text-sm text-ink-secondary">
        This report has reached a final status; no further transitions are available.
      </p>
    );
  }

  function handleSubmit(e) {
    e.preventDefault();
    if (requiresNote(toStatus) && !note.trim()) {
      setNoteError('A note is required to resolve or reject a report.');
      return;
    }
    setNoteError(null);
    setError(null);
    setSaving(true);
    api
      .post(`/api/workflow/reports/${reportId}/status`, {
        toStatus,
        note: note.trim() || null,
      })
      .then(() => {
        setNote('');
        onUpdated();
      })
      .catch((err) => setError(apiErrorMessage(err, 'Failed to update the report status.')))
      .finally(() => setSaving(false));
  }

  // Resolve is the primary CTA called out by the design table; other
  // transitions keep the neutral update copy.
  const isResolving = toStatus === 'Resolved';
  const ctaLabel = isResolving ? 'Mark Resolved' : 'Update Status';
  const ctaHoverLabel = isResolving ? 'Close it out!' : 'Apply changes!';

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-3">
      <label className="flex flex-col gap-1 text-sm text-ink-primary">
        Change status to
        <select
          aria-label="New status"
          value={toStatus}
          onChange={(e) => {
            setToStatus(e.target.value);
            setNoteError(null);
          }}
          className="px-2.5 py-1.5 rounded-md border border-gray-300 text-sm max-w-[16rem] bg-white"
        >
          {options.map((status) => (
            <option key={status} value={status}>
              {statusLabel(status)}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-sm text-ink-primary">
        Note {requiresNote(toStatus) ? '(required)' : '(optional)'}
        <textarea
          aria-label="Transition note"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={3}
          className="px-2.5 py-1.5 rounded-md border border-gray-300 text-sm"
        />
      </label>
      {noteError && (
        <p role="alert" className="text-sm text-status-Rejected-text m-0">
          {noteError}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-status-Rejected-text m-0">
          {error}
        </p>
      )}
      <CtaButton label={ctaLabel} hoverLabel={ctaHoverLabel} disabled={saving} loading={saving} />
    </form>
  );
}

export default function ReportDetailPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const role = user?.role;
  const [report, setReport] = useState(null);
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState(null);

  const hasPhoto = Boolean(report?.photo_url || report?.thumb_url);
  const photoUrl = hasPhoto
    ? `${import.meta.env.VITE_API_BASE_URL ?? ''}/api/reports/${id}/photo`
    : null;
  const { src: photoSrc, loading: photoLoading } = useAuthedImage(photoUrl);

  const loadReport = useCallback(() => {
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

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  const backLink = role === 'officer' ? '/queue' : role === 'admin' ? '/admin/users' : '/dashboard';
  const backLabel =
    role === 'officer' ? 'Back to Queue' : role === 'admin' ? 'Back to Users' : 'Back to Dashboard';

  if (loading) {
    return <p className="p-8">Loading…</p>;
  }

  if (notFound) {
    return (
      <div className="p-8 text-center">
        <h2 className="text-xl font-bold mb-2">Report not found or not accessible.</h2>
        <p className="text-ink-secondary">
          The report you requested does not exist or you do not have permission to view it.
        </p>
        <Link to="/dashboard" className="text-brand">
          Back to Dashboard
        </Link>
      </div>
    );
  }

  if (error) {
    return (
      <p role="alert" className="p-8 text-status-Rejected-text">
        {error}
      </p>
    );
  }

  return (
    <div className="p-6 max-w-5xl mx-auto grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_20rem] gap-6 items-start">
      {/* Frosted-glass side panel: status + primary actions first in DOM/mobile */}
      <aside className="glass rounded-2xl shadow-panel p-5 lg:order-2 lg:sticky lg:top-24">
        <div className="flex justify-between items-center gap-3 mb-4">
          <StatusBadge status={report.status} />
          {role === 'admin' && (
            <Link
              to={`/admin/assign/${id}`}
              className="text-brand font-semibold text-sm no-underline border border-brand px-3 py-1 rounded-full hover:bg-brand-light transition-colors duration-150"
            >
              Assign
            </Link>
          )}
        </div>

        {/* Status transition form (officer/admin only) */}
        {(role === 'officer' || role === 'admin') && (
          <section>
            <h2 className="text-base font-semibold mb-3 text-ink-primary">Update Status</h2>
            <StatusTransitionForm
              reportId={id}
              currentStatus={report.status}
              onUpdated={loadReport}
            />
          </section>
        )}
      </aside>

      {/* Main content: title, description, category, photo, timeline, accordions */}
      <div className="lg:order-1 min-w-0">
        <section className="mb-8">
          <h1 className="text-2xl font-bold m-0 mb-2">{report.title}</h1>
          <p className="text-ink-secondary text-sm mb-4 m-0">
            {report.category} · Submitted {new Date(report.created_at).toLocaleDateString()}
          </p>
          <p className="text-gray-700 leading-relaxed m-0">{report.description}</p>
        </section>

        {/* Photo */}
        {hasPhoto && (
          <section className="mb-8">
            <h2 className="text-base font-semibold mb-2">Photo</h2>
            {photoLoading ? (
              <p className="text-ink-muted text-sm">Loading photo…</p>
            ) : photoSrc ? (
              <img
                src={photoSrc}
                alt="Report photo"
                className="max-w-full rounded-lg border border-gray-200"
              />
            ) : (
              <p className="text-ink-muted text-sm">Photo unavailable.</p>
            )}
          </section>
        )}

        {/* Status timeline (always visible, default open) */}
        <section className="mb-8">
          <h2 className="text-base font-semibold mb-4">Status Timeline</h2>
          <HistoryTimeline history={history} />
        </section>

        {/* Raw coordinates - collapsed by default */}
        <Accordion title="Raw coordinates" defaultOpen={false} className="mb-4">
          <div className="text-sm text-gray-700">
            <p className="my-1">
              <strong>Latitude:</strong> {report.latitude}
            </p>
            <p className="my-1">
              <strong>Longitude:</strong> {report.longitude}
            </p>
            {report.address_text && (
              <p className="my-1">
                <strong>Address:</strong> {report.address_text}
              </p>
            )}
          </div>
        </Accordion>

        {/* Internal IDs - collapsed by default */}
        <Accordion title="Internal IDs" defaultOpen={false} className="mb-4">
          <div className="text-sm text-gray-700">
            <p className="my-1">
              <strong>Report ID:</strong> {report.id}
            </p>
            <p className="my-1">
              <strong>Citizen ID:</strong> {report.citizen_id}
            </p>
            {report.department_id && (
              <p className="my-1">
                <strong>Department ID:</strong> {report.department_id}
              </p>
            )}
            {report.officer_id && (
              <p className="my-1">
                <strong>Officer ID:</strong> {report.officer_id}
              </p>
            )}
          </div>
        </Accordion>

        <Link to={backLink} className="text-brand text-sm">
          ← {backLabel}
        </Link>
      </div>
    </div>
  );
}
