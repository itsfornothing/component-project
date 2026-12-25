import React, { useState, useEffect, useCallback } from 'react';
import api from '../services/api.js';
import { apiErrorMessage } from '../utils/apiError.js';

const LIMIT = 20;

export default function AdminUsersPage() {
  const [users, setUsers] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, pages: 1, total: 0 });

  const [page, setPage] = useState(1);
  const [appliedRole, setAppliedRole] = useState('');
  const [appliedDept, setAppliedDept] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [deptFilter, setDeptFilter] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);

  // Create-user form
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState('officer');
  const [departmentId, setDepartmentId] = useState('');
  const [saving, setSaving] = useState(false);

  const loadUsers = useCallback(
    (targetPage) => {
      setLoading(true);
      setError(null);
      const params = { page: targetPage, limit: LIMIT };
      if (appliedRole) params.role = appliedRole;
      if (appliedDept) params.departmentId = appliedDept;
      api
        .get('/api/users', { params })
        .then((res) => {
          const data = res.data;
          const list = Array.isArray(data) ? data : (data.users ?? []);
          setUsers(list);
          setPagination(
            data.pagination ?? {
              page: targetPage,
              pages: Math.max(1, Math.ceil(list.length / LIMIT)),
              total: list.length,
            }
          );
        })
        .catch((err) => setError(apiErrorMessage(err, 'Failed to load users.')))
        .finally(() => setLoading(false));
    },
    [appliedRole, appliedDept]
  );

  useEffect(() => {
    loadUsers(page);
  }, [loadUsers, page]);

  useEffect(() => {
    api
      .get('/api/departments')
      .then((res) => {
        const data = res.data;
        setDepartments(Array.isArray(data) ? data : (data.departments ?? []));
      })
      .catch(() => setDepartments([]));
  }, []);

  function applyFilters(e) {
    e.preventDefault();
    setAppliedRole(roleFilter);
    setAppliedDept(deptFilter);
    setPage(1);
  }

  function handleCreateUser(e) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    api
      .post('/api/users', {
        fullName,
        email,
        password,
        role,
        departmentId: departmentId || null,
      })
      .then(() => {
        setFullName('');
        setEmail('');
        setPassword('');
        setRole('officer');
        setDepartmentId('');
        setNotice('User created.');
        setPage(1);
        loadUsers(1);
      })
      .catch((err) => setError(apiErrorMessage(err, 'Failed to create user.')))
      .finally(() => setSaving(false));
  }

  function handleDepartmentChange(user, nextDepartmentId) {
    setError(null);
    setNotice(null);
    api
      .patch(`/api/users/${user.user_id}`, { departmentId: nextDepartmentId || null })
      .then(() => {
        setNotice('User updated.');
        loadUsers(page);
      })
      .catch((err) => setError(apiErrorMessage(err, 'Failed to update user.')));
  }

  function handleToggleActive(user) {
    setError(null);
    setNotice(null);
    api
      .patch(`/api/users/${user.user_id}`, { isActive: !user.is_active })
      .then(() => {
        setNotice('User updated.');
        loadUsers(page);
      })
      .catch((err) => setError(apiErrorMessage(err, 'Failed to update user.')));
  }

  const inputStyle = {
    padding: '0.4rem 0.6rem',
    borderRadius: '0.4rem',
    border: '1px solid #D1D5DB',
    fontSize: '0.875rem',
  };

  return (
    <div style={{ padding: '1.5rem', maxWidth: '1100px', margin: '0 auto' }}>
      <h1 style={{ fontSize: '1.5rem', fontWeight: 700, marginBottom: '1.5rem' }}>Users</h1>

      {error && (
        <p role="alert" style={{ color: '#9F1239', marginBottom: '1rem' }}>
          {error}
        </p>
      )}
      {notice && (
        <p role="status" style={{ color: '#166534', marginBottom: '1rem' }}>
          {notice}
        </p>
      )}

      {/* Filters */}
      <form
        onSubmit={applyFilters}
        style={{
          display: 'flex',
          gap: '0.75rem',
          flexWrap: 'wrap',
          alignItems: 'flex-end',
          marginBottom: '1.5rem',
        }}
      >
        <label style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
          Role
          <select
            aria-label="Filter by role"
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            style={inputStyle}
          >
            <option value="">All roles</option>
            <option value="citizen">citizen</option>
            <option value="officer">officer</option>
            <option value="admin">admin</option>
          </select>
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
          Department
          <select
            aria-label="Filter by department"
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value)}
            style={inputStyle}
          >
            <option value="">All departments</option>
            {departments.map((dept) => (
              <option key={dept.id} value={dept.id}>
                {dept.name}
              </option>
            ))}
          </select>
        </label>
        <button
          type="submit"
          style={{
            backgroundColor: '#2563EB',
            color: '#fff',
            padding: '0.5rem 1.25rem',
            borderRadius: '0.5rem',
            border: 'none',
            fontWeight: 600,
          }}
        >
          Apply Filters
        </button>
      </form>

      {/* Create-user form */}
      <form
        onSubmit={handleCreateUser}
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
          gap: '0.75rem',
          alignItems: 'end',
          padding: '1rem',
          border: '1px solid #E5E7EB',
          borderRadius: '0.75rem',
          backgroundColor: '#fff',
          marginBottom: '2rem',
        }}
      >
        <h2 style={{ gridColumn: '1 / -1', fontSize: '1rem', fontWeight: 600, margin: 0 }}>
          Create User
        </h2>
        <label style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
          Full name
          <input
            aria-label="Full name"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            style={inputStyle}
            required
          />
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
          Email
          <input
            aria-label="Email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            style={inputStyle}
            required
          />
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
          Password
          <input
            aria-label="Password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            style={inputStyle}
            required
          />
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
          Role
          <select
            aria-label="Role"
            value={role}
            onChange={(e) => setRole(e.target.value)}
            style={inputStyle}
          >
            <option value="officer">officer</option>
            <option value="admin">admin</option>
          </select>
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
          Department
          <select
            aria-label="Department"
            value={departmentId}
            onChange={(e) => setDepartmentId(e.target.value)}
            style={inputStyle}
          >
            <option value="">No department</option>
            {departments.map((dept) => (
              <option key={dept.id} value={dept.id}>
                {dept.name}
              </option>
            ))}
          </select>
        </label>
        <button
          type="submit"
          disabled={saving}
          style={{
            backgroundColor: '#2563EB',
            color: '#fff',
            padding: '0.5rem 1.25rem',
            borderRadius: '0.5rem',
            border: 'none',
            fontWeight: 600,
          }}
        >
          {saving ? 'Creating…' : 'Create User'}
        </button>
      </form>

      {/* Users table */}
      {loading ? (
        <p>Loading…</p>
      ) : users.length === 0 ? (
        <p style={{ color: '#6B7280' }}>No users match the current filters.</p>
      ) : (
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.875rem' }}>
          <thead>
            <tr style={{ borderBottom: '2px solid #E5E7EB', textAlign: 'left', color: '#6B7280' }}>
              <th style={{ padding: '0.5rem 0.75rem' }}>Name</th>
              <th style={{ padding: '0.5rem 0.75rem' }}>Email</th>
              <th style={{ padding: '0.5rem 0.75rem' }}>Role</th>
              <th style={{ padding: '0.5rem 0.75rem' }}>Department</th>
              <th style={{ padding: '0.5rem 0.75rem' }}>Active</th>
            </tr>
          </thead>
          <tbody>
            {users.map((user) => (
              <tr key={user.user_id} style={{ borderBottom: '1px solid #E5E7EB' }}>
                <td style={{ padding: '0.5rem 0.75rem', fontWeight: 600 }}>{user.full_name}</td>
                <td style={{ padding: '0.5rem 0.75rem', color: '#6B7280' }}>{user.email}</td>
                <td style={{ padding: '0.5rem 0.75rem' }}>{user.role}</td>
                <td style={{ padding: '0.5rem 0.75rem' }}>
                  <select
                    aria-label={`Department for ${user.full_name}`}
                    value={user.department_id ?? ''}
                    onChange={(e) => handleDepartmentChange(user, e.target.value)}
                    style={inputStyle}
                  >
                    <option value="">No department</option>
                    {departments.map((dept) => (
                      <option key={dept.id} value={dept.id}>
                        {dept.name}
                      </option>
                    ))}
                  </select>
                </td>
                <td style={{ padding: '0.5rem 0.75rem' }}>
                  <button type="button" onClick={() => handleToggleActive(user)} style={inputStyle}>
                    {user.is_active ? 'Deactivate' : 'Activate'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {/* Pagination */}
      {!loading && users.length > 0 && (
        <div
          style={{ display: 'flex', gap: '0.75rem', marginTop: '1.5rem', justifyContent: 'center' }}
        >
          <button
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            disabled={page === 1}
            style={{ ...inputStyle, opacity: page === 1 ? 0.5 : 1 }}
          >
            Previous
          </button>
          <span style={{ lineHeight: '2rem', fontSize: '0.875rem', color: '#6B7280' }}>
            Page {page} of {pagination.pages ?? 1}
          </span>
          <button
            onClick={() => setPage((p) => p + 1)}
            disabled={page >= (pagination.pages ?? 1)}
            style={{ ...inputStyle, opacity: page >= (pagination.pages ?? 1) ? 0.5 : 1 }}
          >
            Next
          </button>
        </div>
      )}
    </div>
  );
}
