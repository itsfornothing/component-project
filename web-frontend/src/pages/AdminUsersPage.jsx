import React, { useState, useEffect, useCallback } from 'react';
import { UsersIcon } from '@heroicons/react/24/outline';
import api from '../services/api.js';
import { apiErrorMessage } from '../utils/apiError.js';
import PageHeader from '../components/ui/PageHeader.jsx';
import Card from '../components/ui/Card.jsx';
import Button from '../components/ui/Button.jsx';
import Input from '../components/ui/Input.jsx';
import Select from '../components/ui/Select.jsx';
import EmptyState from '../components/ui/EmptyState.jsx';
import ErrorState from '../components/ui/ErrorState.jsx';
import { SkeletonList } from '../components/ui/Skeleton.jsx';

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

  const [loading, setLoading] = useState(true);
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

  function clearFilters() {
    setRoleFilter('');
    setDeptFilter('');
    setAppliedRole('');
    setAppliedDept('');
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

  const hasActiveFilters = Boolean(appliedRole || appliedDept || roleFilter || deptFilter);

  return (
    <div className="mx-auto w-full max-w-6xl">
      <PageHeader
        title="Users"
        description="Create accounts and manage roles, departments and access."
      />

      {error && (
        <ErrorState
          title="Something went wrong"
          message={error}
          onRetry={() => loadUsers(page)}
          className="mb-5"
        />
      )}
      {notice && (
        <p
          role="status"
          className="mb-5 mt-0 rounded-control border border-status-Resolved-dot/40 bg-status-Resolved-bg px-4 py-2.5 text-sm font-medium text-status-Resolved-text"
        >
          {notice}
        </p>
      )}

      <Card className="mb-6">
        <h2 className="mb-4 mt-0 text-base font-semibold text-ink">Create user</h2>
        <form
          onSubmit={handleCreateUser}
          className="grid grid-cols-1 items-end gap-4 sm:grid-cols-2 lg:grid-cols-3"
        >
          <Input
            id="create-full-name"
            label="Full name"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            required
            autoComplete="name"
          />
          <Input
            id="create-email"
            label="Email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            autoComplete="off"
          />
          <Input
            id="create-password"
            label="Password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            autoComplete="new-password"
          />
          <Select
            id="create-role"
            label="Role"
            value={role}
            onChange={(e) => setRole(e.target.value)}
          >
            <option value="officer">Officer</option>
            <option value="admin">Admin</option>
          </Select>
          <Select
            id="create-department"
            label="Department"
            value={departmentId}
            onChange={(e) => setDepartmentId(e.target.value)}
          >
            <option value="">No department</option>
            {departments.map((dept) => (
              <option key={dept.id} value={dept.id}>
                {dept.name}
              </option>
            ))}
          </Select>
          <Button type="submit" loading={saving} className="justify-self-start">
            {saving ? 'Creating…' : 'Create User'}
          </Button>
        </form>
      </Card>

      <section aria-labelledby="all-users-heading">
        <h2 id="all-users-heading" className="mb-3 mt-0 text-xl font-semibold text-ink">
          All users
        </h2>

        <Card className="mb-4 p-4">
          <form
            onSubmit={applyFilters}
            className="flex flex-wrap items-end gap-4"
            aria-label="Filter users"
          >
            <Select
              id="filter-role"
              label="Role"
              aria-label="Filter by role"
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
              containerClassName="w-full sm:w-44"
            >
              <option value="">All roles</option>
              <option value="citizen">Citizen</option>
              <option value="officer">Officer</option>
              <option value="admin">Admin</option>
            </Select>
            <Select
              id="filter-department"
              label="Department"
              aria-label="Filter by department"
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
              containerClassName="w-full sm:w-52"
            >
              <option value="">All departments</option>
              {departments.map((dept) => (
                <option key={dept.id} value={dept.id}>
                  {dept.name}
                </option>
              ))}
            </Select>
            <Button type="submit" variant="secondary">
              Apply Filters
            </Button>
          </form>
        </Card>

        {loading ? (
          <SkeletonList rows={4} label="Loading users…" />
        ) : users.length === 0 && !error ? (
          <EmptyState
            icon={UsersIcon}
            title="No users found"
            description="Adjust or clear the filters to see more accounts, or create a new user using the form above."
            action={
              hasActiveFilters ? (
                <Button variant="secondary" onClick={clearFilters}>
                  Clear filters
                </Button>
              ) : undefined
            }
          />
        ) : users.length > 0 ? (
          <div className="overflow-x-auto rounded-card border border-line bg-surface">
            <table className="w-full border-collapse text-left text-sm">
              <thead className="border-b border-line bg-canvas text-xs text-ink-secondary">
                <tr>
                  <th className="px-4 py-3 font-semibold">Name</th>
                  <th className="px-4 py-3 font-semibold">Email</th>
                  <th className="px-4 py-3 font-semibold">Role</th>
                  <th className="px-4 py-3 font-semibold">Department</th>
                  <th className="px-4 py-3 font-semibold">Active</th>
                </tr>
              </thead>
              <tbody>
                {users.map((user) => (
                  <tr key={user.user_id} className="border-b border-line last:border-b-0">
                    <td className="px-4 py-3 font-semibold text-ink">{user.full_name}</td>
                    <td className="px-4 py-3 text-ink-secondary">{user.email}</td>
                    <td className="px-4 py-3 capitalize text-ink">{user.role}</td>
                    <td className="px-4 py-3">
                      <Select
                        aria-label={`Department for ${user.full_name}`}
                        value={user.department_id ?? ''}
                        onChange={(e) => handleDepartmentChange(user, e.target.value)}
                        containerClassName="min-w-[160px]"
                      >
                        <option value="">No department</option>
                        {departments.map((dept) => (
                          <option key={dept.id} value={dept.id}>
                            {dept.name}
                          </option>
                        ))}
                      </Select>
                    </td>
                    <td className="px-4 py-3">
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => handleToggleActive(user)}
                      >
                        {user.is_active ? 'Deactivate' : 'Activate'}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}

        {!loading && users.length > 0 && (
          <nav aria-label="User pages" className="mt-6 flex items-center justify-center gap-3">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setPage((current) => Math.max(1, current - 1))}
              disabled={page === 1}
            >
              Previous
            </Button>
            <span className="text-sm text-ink-secondary">
              Page {page} of {pagination.pages ?? 1}
            </span>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setPage((current) => current + 1)}
              disabled={page >= (pagination.pages ?? 1)}
            >
              Next
            </Button>
          </nav>
        )}
      </section>
    </div>
  );
}
