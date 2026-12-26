import React, { useState, useEffect, useCallback } from 'react';
import { useParams, Link } from 'react-router-dom';
import { ArrowLeftIcon, DocumentTextIcon } from '@heroicons/react/24/outline';
import api from '../services/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useAuthedImage } from '../hooks/useAuthedImage.js';
import { statusLabel } from '../utils/statusLabel.js';
import { allowedTransitions, requiresNote } from '../utils/transitions.js';
import { apiErrorMessage } from '../utils/apiError.js';
import { roleHome, roleHomeBackLabel } from '../utils/roleHome.js';
import StatusBadge from '../components/StatusBadge.jsx';
import Accordion from '../components/Accordion.jsx';
import CtaButton from '../components/CtaButton.jsx';
import PageHeader from '../components/ui/PageHeader.jsx';
import Card from '../components/ui/Card.jsx';
import { ButtonLink } from '../components/ui/Button.jsx';
import Select from '../components/ui/Select.jsx';
import Textarea from '../components/ui/Textarea.jsx';
import ErrorState from '../components/ui/ErrorState.jsx';
import Skeleton from '../components/ui/Skeleton.jsx';

function HistoryTimeline({ history }) {
  if (!history || history.length === 0) {
    return (
      <p className="m-0 text-sm text-ink-secondary">
        No status changes recorded yet. Updates will appear here as the report moves through the
        process.
      </p>
    );
  }

  return (
    <ol className="m-0 list-none border-l-2 border-line p-0">
      {history.map((entry) => (
        <li key={entry.id} className="relative pb-4 pl-4 last:pb-0">
          <span
            aria-hidden="true"
            className="absolute -left-[6px] top-1 h-2.5 w-2.5 rounded-full border-2 border-surface bg-brand"
          />
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={entry.from_status} />
            <span className="text-sm text-ink-secondary" aria-hidden="true">
              →
            </span>
            <StatusBadge status={entry.to_status} />
          </div>
          {entry.note && <p className="mb-0 mt-1.5 text-sm text-ink">{entry.note}</p>}
          <p className="mb-0 mt-0.5 text-xs text-ink-secondary">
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
      <p className="m-0 text-sm text-ink-secondary">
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

  const isResolving = toStatus === 'Resolved';
  const ctaLabel = isResolving ? 'Mark Resolved' : 'Update status';
  const ctaHoverLabel = isResolving ? 'Close it out' : 'Apply changes';

  return (
    <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
      <Select
        id="new-status"
        label="New status"
        value={toStatus}
        onChange={(e) => {
          setToStatus(e.target.value);
          setNoteError(null);
        }}
        containerClassName="max-w-[16rem]"
      >
        {options.map((status) => (
          <option key={status} value={status}>
            {statusLabel(status)}
          </option>
        ))}
      </Select>

      <Textarea
        id="transition-note"
        label="Transition note"
        value={note}
        onChange={(e) => {
          setNote(e.target.value);
          if (noteError) setNoteError(null);
        }}
        rows={3}
        hint={
          requiresNote(toStatus)
            ? 'Required to resolve or reject this report.'
            : 'Optional note for the timeline.'
        }
      />

      {noteError && (
        <p role="alert" className="m-0 text-sm text-status-Rejected-text">
          {noteError}
        </p>
      )}
      {error && (
        <p role="alert" className="m-0 text-sm text-status-Rejected-text">
          {error}
        </p>
      )}
      <CtaButton
        type="submit"
        label={ctaLabel}
        hoverLabel={ctaHoverLabel}
        disabled={saving}
        loading={saving}
        className="self-start"
      />
    </form>
  );
}

function TechnicalDetails({ report }) {
  const details = [
    ['Latitude', report.latitude],
    ['Longitude', report.longitude],
    ...(report.address_text ? [['Address', report.address_text]] : []),
    ['Report ID', report.id],
    ['Citizen ID', report.citizen_id],
    ...(report.department_id ? [['Department ID', report.department_id]] : []),
    ...(report.officer_id ? [['Officer ID', report.officer_id]] : []),
  ];

  return (
    <Accordion
      title="Technical details"
      defaultOpen={false}
      className="rounded-card border border-line bg-surface"
    >
      <dl className="m-0 grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
        {details.map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs font-medium text-ink-secondary">{label}</dt>
            <dd className="m-0 mt-0.5 break-words text-sm text-ink">{value ?? '—'}</dd>
          </div>
        ))}
      </dl>
    </Accordion>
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

  const backLink = roleHome(role);
  const backLabel = roleHomeBackLabel(role);

  if (loading) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="mx-auto flex w-full max-w-5xl flex-col gap-4"
      >
        <span className="sr-only">Loading report…</span>
        <Skeleton className="h-8 w-2/3" />
        <Skeleton className="h-4 w-1/3" />
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <Skeleton className="h-40 w-full rounded-card" />
          <Skeleton className="h-28 w-full rounded-card" />
        </div>
      </div>
    );
  }

  if (notFound) {
    return (
      <div className="mx-auto flex max-w-lg flex-col items-center py-12 text-center">
        <span className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-canvas text-ink-secondary">
          <DocumentTextIcon className="h-6 w-6" aria-hidden="true" />
        </span>
        <h1 className="mb-2 mt-0 text-2xl font-bold tracking-tight text-ink">
          Report not found or not accessible
        </h1>
        <p className="m-0 text-base text-ink-secondary">
          The report you requested does not exist or you do not have permission to view it.
        </p>
        <ButtonLink to={backLink} className="mt-6">
          {backLabel}
        </ButtonLink>
      </div>
    );
  }

  if (error) {
    return (
      <div className="mx-auto w-full max-w-3xl py-8">
        <ErrorState
          title="Couldn’t load this report"
          message={error}
          onRetry={loadReport}
        />
      </div>
    );
  }

  const submittedDate = report.created_at
    ? new Date(report.created_at).toLocaleDateString()
    : '';

  return (
    <div className="mx-auto w-full max-w-5xl">
      <PageHeader
        title={report.title}
        description={`${report.category ?? 'Uncategorised'}${
          submittedDate ? ` · Submitted ${submittedDate}` : ''
        }`}
      />

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        {/* Status and next action first in reading order, solid surface */}
        <section
          aria-label="Status and next action"
          className="rounded-card border border-line bg-surface p-5 lg:sticky lg:top-24 lg:order-2"
        >
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="text-sm font-medium text-ink-secondary">Status</span>
              <StatusBadge status={report.status} />
            </div>
            {role === 'admin' && (
              <ButtonLink to={`/admin/assign/${id}`} size="sm">
                Assign
              </ButtonLink>
            )}
          </div>

          {(role === 'officer' || role === 'admin') && (
            <section aria-label="Update status" className="border-t border-line pt-4">
              <h2 className="mb-3 mt-0 text-base font-semibold text-ink">Update status</h2>
              <StatusTransitionForm
                reportId={id}
                currentStatus={report.status}
                onUpdated={loadReport}
              />
            </section>
          )}
        </section>

        <div className="flex min-w-0 flex-col gap-6 lg:order-1">
          <Card>
            <h2 className="mb-2 mt-0 text-base font-semibold text-ink">Description</h2>
            <p className="m-0 text-base leading-relaxed text-ink">{report.description}</p>
          </Card>

          {hasPhoto && (
            <Card>
              <h2 className="mb-3 mt-0 text-base font-semibold text-ink">Photo</h2>
              {photoLoading ? (
                <div role="status" aria-live="polite">
                  <span className="sr-only">Loading photo…</span>
                  <Skeleton className="h-56 w-full rounded-card" />
                </div>
              ) : photoSrc ? (
                <img
                  src={photoSrc}
                  alt="Report photo"
                  className="max-w-full rounded-control border border-line"
                />
              ) : (
                <p className="m-0 text-sm text-ink-secondary">Photo unavailable.</p>
              )}
            </Card>
          )}

          <Card>
            <h2 className="mb-4 mt-0 text-base font-semibold text-ink">Status timeline</h2>
            <HistoryTimeline history={history} />
          </Card>

          <TechnicalDetails report={report} />

          <div>
            <Link
              to={backLink}
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand underline-offset-2 hover:text-brand-hover hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2"
            >
              <ArrowLeftIcon className="h-4 w-4" aria-hidden="true" />
              {backLabel}
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
