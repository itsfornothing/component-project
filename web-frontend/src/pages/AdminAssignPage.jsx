import React, { useState, useEffect, useCallback } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { ArrowLeftIcon } from '@heroicons/react/24/outline';
import api from '../services/api.js';
import { apiErrorMessage, statusCode } from '../utils/apiError.js';
import CtaButton from '../components/CtaButton.jsx';
import Accordion from '../components/Accordion.jsx';
import StatusBadge from '../components/StatusBadge.jsx';
import PageHeader from '../components/ui/PageHeader.jsx';
import Card from '../components/ui/Card.jsx';
import Select from '../components/ui/Select.jsx';
import ErrorState from '../components/ui/ErrorState.jsx';
import Skeleton from '../components/ui/Skeleton.jsx';

export default function AdminAssignPage() {
  const { id } = useParams();
  const navigate = useNavigate();

  const [report, setReport] = useState(null);
  const [departments, setDepartments] = useState([]);
  const [departmentId, setDepartmentId] = useState('');
  const [officers, setOfficers] = useState([]);
  const [officerId, setOfficerId] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [submitError, setSubmitError] = useState(null);
  const [officersError, setOfficersError] = useState(null);
  const [officerReloadKey, setOfficerReloadKey] = useState(0);
  const [saving, setSaving] = useState(false);

  const loadAssignmentData = useCallback(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    Promise.all([api.get(`/api/reports/${id}`), api.get('/api/departments')])
      .then(([reportRes, deptRes]) => {
        if (cancelled) return;
        const loadedReport = reportRes.data;
        const deptData = deptRes.data;
        const deptList = Array.isArray(deptData) ? deptData : (deptData.departments ?? []);
        setReport(loadedReport);
        setDepartments(deptList);
        // Default to the report's current department when it already has one.
        setDepartmentId(loadedReport.department_id ?? '');
      })
      .catch((err) => {
        if (cancelled) return;
        setLoadError(
          statusCode(err) === 404
            ? 'Report not found or not accessible.'
            : apiErrorMessage(err, 'Failed to load report.')
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  useEffect(() => loadAssignmentData(), [loadAssignmentData]);

  // Populate the officer dropdown whenever the selected department changes.
  useEffect(() => {
    if (!departmentId) {
      setOfficers([]);
      setOfficersError(null);
      return undefined;
    }
    let cancelled = false;
    setOfficersError(null);
    api
      .get('/api/users', {
        params: { role: 'officer', departmentId, page: 1, limit: 100 },
      })
      .then((res) => {
        if (cancelled) return;
        const data = res.data;
        setOfficers(Array.isArray(data) ? data : (data.users ?? []));
      })
      .catch((err) => {
        if (!cancelled) {
          setOfficers([]);
          setOfficersError(apiErrorMessage(err, 'Failed to load officers.'));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [departmentId, officerReloadKey]);

  function handleAssign(e) {
    e.preventDefault();
    if (!departmentId) {
      setSubmitError('Please choose a department before assigning.');
      return;
    }
    setSaving(true);
    setSubmitError(null);
    api
      .post(`/api/workflow/reports/${id}/assign`, {
        departmentId,
        officerId: officerId || null,
      })
      .then(() => navigate(`/reports/${id}`))
      .catch((err) => {
        const status = statusCode(err);
        setSubmitError(
          apiErrorMessage(
            err,
            status === 409
              ? 'This report can no longer be assigned.'
              : status === 422
                ? 'The selected department or officer is not valid for assignment.'
                : 'Failed to assign the report.'
          )
        );
      })
      .finally(() => setSaving(false));
  }

  if (loading) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="mx-auto flex w-full max-w-2xl flex-col gap-4"
      >
        <span className="sr-only">Loading report…</span>
        <Skeleton className="h-8 w-1/2" />
        <Skeleton className="h-4 w-2/3" />
        <Skeleton className="h-56 w-full rounded-card" />
      </div>
    );
  }

  if (!report) {
    return (
      <div className="mx-auto w-full max-w-2xl">
        <PageHeader
          title="Assign report"
          description="Choose a department and an optional officer for this report."
        />
        <ErrorState
          title="Couldn’t open this report"
          message={loadError || 'The report could not be loaded.'}
          onRetry={loadAssignmentData}
          className="mb-5"
        />
        <Link
          to="/admin/reports"
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand underline-offset-2 hover:text-brand-hover hover:underline"
        >
          <ArrowLeftIcon className="h-4 w-4" aria-hidden="true" />
          Back to all reports
        </Link>
      </div>
    );
  }

  const selectedOfficer = officers.find((officer) => officer.user_id === officerId);

  return (
    <div className="mx-auto w-full max-w-2xl">
      <PageHeader
        title="Assign report"
        description={`${report.title} · ${report.category ?? 'Uncategorised'}`}
      />

      <div className="mb-5 flex items-center gap-2">
        <span className="text-sm font-medium text-ink-secondary">Current status</span>
        <StatusBadge status={report.status} />
      </div>

      {submitError && (
        <div
          role="alert"
          className="mb-5 rounded-card border border-status-Rejected-dot/40 bg-status-Rejected-bg px-4 py-3 text-sm text-status-Rejected-text"
        >
          {submitError}
        </div>
      )}

      <Card>
        <form onSubmit={handleAssign} noValidate className="flex flex-col gap-5">
          <Select
            id="assign-department"
            label="Department"
            value={departmentId}
            onChange={(e) => {
              setDepartmentId(e.target.value);
              setOfficerId('');
            }}
          >
            <option value="">Choose a department…</option>
            {departments.map((dept) => (
              <option key={dept.id} value={dept.id}>
                {dept.name}
              </option>
            ))}
          </Select>

          <Select
            id="assign-officer"
            label="Officer"
            hint="Optional — leave unassigned to send the report to the whole department."
            value={officerId}
            onChange={(e) => setOfficerId(e.target.value)}
            disabled={!departmentId}
          >
            <option value="">Department queue (all officers)</option>
            {officers.map((officer) => (
              <option key={officer.user_id} value={officer.user_id}>
                {officer.full_name} ({officer.email})
              </option>
            ))}
          </Select>

          {officersError && (
            <ErrorState
              title="Couldn’t load officers"
              message={officersError}
              onRetry={() => setOfficerReloadKey((value) => value + 1)}
            />
          )}

          <Accordion
            title="Officer details"
            defaultOpen={false}
            className="rounded-card border border-line bg-surface"
          >
            {selectedOfficer ? (
              <dl className="m-0 grid grid-cols-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
                <div>
                  <dt className="text-xs font-medium text-ink-secondary">Name</dt>
                  <dd className="m-0 mt-0.5 text-ink">{selectedOfficer.full_name}</dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-ink-secondary">Email</dt>
                  <dd className="m-0 mt-0.5 break-words text-ink">{selectedOfficer.email}</dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-ink-secondary">Department</dt>
                  <dd className="m-0 mt-0.5 text-ink">
                    {departments.find((department) => department.id === departmentId)?.name ??
                      'N/A'}
                  </dd>
                </div>
              </dl>
            ) : (
              <p className="m-0 text-sm text-ink-secondary">
                Select an officer to view their details.
              </p>
            )}
          </Accordion>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <CtaButton
              label="Assign"
              hoverLabel="Send to department"
              disabled={saving}
              loading={saving}
            />
            <Link
              to="/admin/reports"
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand underline-offset-2 hover:text-brand-hover hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2"
            >
              <ArrowLeftIcon className="h-4 w-4" aria-hidden="true" />
              Back to all reports
            </Link>
          </div>
        </form>
      </Card>
    </div>
  );
}
