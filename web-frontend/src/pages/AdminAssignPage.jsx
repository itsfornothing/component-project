import React, { useState, useEffect } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import api from '../services/api.js';
import { apiErrorMessage, statusCode } from '../utils/apiError.js';
import CtaButton from '../components/CtaButton.jsx';
import Accordion from '../components/Accordion.jsx';
import StatusBadge from '../components/StatusBadge.jsx';

export default function AdminAssignPage() {
  const { id } = useParams();
  const navigate = useNavigate();

  const [report, setReport] = useState(null);
  const [departments, setDepartments] = useState([]);
  const [departmentId, setDepartmentId] = useState('');
  const [officers, setOfficers] = useState([]);
  const [officerId, setOfficerId] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  // Load the report and the department list on mount.
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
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
        setError(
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

  // Populate the officer dropdown whenever the selected department changes.
  useEffect(() => {
    if (!departmentId) {
      setOfficers([]);
      return;
    }
    let cancelled = false;
    api
      .get('/api/users', {
        params: { role: 'officer', departmentId, page: 1, limit: 100 },
      })
      .then((res) => {
        if (cancelled) return;
        const data = res.data;
        setOfficers(Array.isArray(data) ? data : (data.users ?? []));
      })
      .catch(() => {
        if (!cancelled) setOfficers([]);
      });
    return () => {
      cancelled = true;
    };
  }, [departmentId]);

  function handleAssign(e) {
    e.preventDefault();
    if (!departmentId) {
      setError('Please choose a department before assigning.');
      return;
    }
    setSaving(true);
    setError(null);
    api
      .post(`/api/workflow/reports/${id}/assign`, {
        departmentId,
        officerId: officerId || null,
      })
      .then(() => navigate(`/reports/${id}`))
      .catch((err) => {
        const status = statusCode(err);
        setError(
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

  const inputStyle = {
    padding: '0.4rem 0.6rem',
    borderRadius: '0.4rem',
    border: '1px solid #D1D5DB',
    fontSize: '0.875rem',
  };

  if (loading) {
    return <p style={{ padding: '2rem' }}>Loading…</p>;
  }

  if (!report) {
    return (
      <div style={{ padding: '2rem', maxWidth: '700px', margin: '0 auto' }}>
        {error && (
          <p role="alert" style={{ color: '#9F1239' }}>
            {error}
          </p>
        )}
        <Link to="/admin/users" style={{ color: '#2563EB' }}>
          ← Back to Users
        </Link>
      </div>
    );
  }

  const selectedOfficer = officers.find((officer) => officer.user_id === officerId);

  return (
    <div style={{ padding: '1.5rem', maxWidth: '700px', margin: '0 auto' }}>
      <h1 style={{ fontSize: '1.5rem', fontWeight: 700 }}>Assign Report</h1>
      <p className="flex items-center gap-2 text-sm text-ink-secondary mb-6">
        <span>
          {report.title} · {report.category ?? 'Uncategorised'} · current status:
        </span>
        <StatusBadge status={report.status} />
      </p>

      {error && (
        <p role="alert" style={{ color: '#9F1239', marginBottom: '1rem' }}>
          {error}
        </p>
      )}

      <form
        onSubmit={handleAssign}
        style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}
      >
        {/* Department selector and officer dropdown - primary content */}
        <label style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
          Department
          <select
            aria-label="Department"
            value={departmentId}
            onChange={(e) => {
              setDepartmentId(e.target.value);
              setOfficerId('');
            }}
            style={inputStyle}
            required
          >
            <option value="">Choose a department…</option>
            {departments.map((dept) => (
              <option key={dept.id} value={dept.id}>
                {dept.name}
              </option>
            ))}
          </select>
        </label>

        <label style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
          Officer (optional — leave unassigned for the whole department)
          <select
            aria-label="Officer"
            value={officerId}
            onChange={(e) => setOfficerId(e.target.value)}
            style={inputStyle}
            disabled={!departmentId}
          >
            <option value="">Department queue (all officers)</option>
            {officers.map((officer) => (
              <option key={officer.user_id} value={officer.user_id}>
                {officer.full_name} ({officer.email})
              </option>
            ))}
          </select>
        </label>

        {/* Officer details - second in hierarchy, collapsed by default */}
        <Accordion title="Officer details" defaultOpen={false}>
          {selectedOfficer ? (
            <div className="text-sm text-gray-700">
              <p className="my-1">
                <strong>Name:</strong> {selectedOfficer.full_name}
              </p>
              <p className="my-1">
                <strong>Email:</strong> {selectedOfficer.email}
              </p>
              <p className="my-1">
                <strong>Department:</strong>{' '}
                {departments.find((d) => d.id === departmentId)?.name ?? 'N/A'}
              </p>
            </div>
          ) : (
            <p className="text-sm text-ink-secondary m-0">
              Select an officer to view their details.
            </p>
          )}
        </Accordion>

        <CtaButton label="Assign" hoverLabel="Done!" disabled={saving} loading={saving} />
      </form>
    </div>
  );
}
