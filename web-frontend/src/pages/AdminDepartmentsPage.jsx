import React, { useState, useEffect, useCallback } from 'react';
import { BuildingOffice2Icon } from '@heroicons/react/24/outline';
import api from '../services/api.js';
import { apiErrorMessage, statusCode } from '../utils/apiError.js';
import PageHeader from '../components/ui/PageHeader.jsx';
import Card from '../components/ui/Card.jsx';
import Button from '../components/ui/Button.jsx';
import Input from '../components/ui/Input.jsx';
import EmptyState from '../components/ui/EmptyState.jsx';
import ErrorState from '../components/ui/ErrorState.jsx';
import { SkeletonList } from '../components/ui/Skeleton.jsx';

export default function AdminDepartmentsPage() {
  const [departments, setDepartments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);

  // Create form
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);

  // Inline edit state (one row at a time)
  const [editingId, setEditingId] = useState(null);
  const [editName, setEditName] = useState('');
  const [editDescription, setEditDescription] = useState('');

  const loadDepartments = useCallback(() => {
    setLoading(true);
    setError(null);
    api
      .get('/api/departments')
      .then((res) => {
        const data = res.data;
        setDepartments(Array.isArray(data) ? data : (data.departments ?? []));
      })
      .catch((err) => setError(apiErrorMessage(err, 'Failed to load departments.')))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    loadDepartments();
  }, [loadDepartments]);

  function handleCreate(e) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    api
      .post('/api/departments', { name, description: description || null })
      .then(() => {
        setName('');
        setDescription('');
        setNotice('Department created.');
        loadDepartments();
      })
      .catch((err) =>
        setError(
          apiErrorMessage(
            err,
            statusCode(err) === 409
              ? 'A department with that name already exists.'
              : 'Failed to create department.'
          )
        )
      )
      .finally(() => setSaving(false));
  }

  function startEdit(dept) {
    setEditingId(dept.id);
    setEditName(dept.name);
    setEditDescription(dept.description ?? '');
  }

  function handleSaveEdit(e) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    api
      .patch(`/api/departments/${editingId}`, {
        name: editName,
        description: editDescription || null,
      })
      .then(() => {
        setEditingId(null);
        setNotice('Department updated.');
        loadDepartments();
      })
      .catch((err) => setError(apiErrorMessage(err, 'Failed to update department.')));
  }

  function handleDelete(dept) {
    setError(null);
    setNotice(null);
    api
      .delete(`/api/departments/${dept.id}`)
      .then(() => {
        setNotice(`Deleted "${dept.name}".`);
        loadDepartments();
      })
      .catch((err) =>
        setError(
          apiErrorMessage(
            err,
            statusCode(err) === 409
              ? 'This department still has officers or assignments and cannot be deleted.'
              : 'Failed to delete department.'
          )
        )
      );
  }

  return (
    <div className="mx-auto w-full max-w-4xl">
      <PageHeader
        title="Departments"
        description="Create and maintain the city departments that reports are assigned to."
      />

      {error && (
        <ErrorState
          title="Something went wrong"
          message={error}
          onRetry={loadDepartments}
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
        <h2 className="mb-4 mt-0 text-base font-semibold text-ink">Create department</h2>
        <form
          onSubmit={handleCreate}
          className="grid grid-cols-1 items-end gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto]"
        >
          <Input
            id="department-name"
            label="Department name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />
          <Input
            id="department-description"
            label="Department description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
          <Button type="submit" loading={saving} className="justify-self-start">
            {saving ? 'Creating…' : 'Add Department'}
          </Button>
        </form>
      </Card>

      {loading ? (
        <SkeletonList rows={3} label="Loading departments…" />
      ) : departments.length === 0 && !error ? (
        <EmptyState
          icon={BuildingOffice2Icon}
          title="No departments yet"
          description="Create the first department using the form above so reports can be assigned to the right team."
        />
      ) : departments.length > 0 ? (
        <ul className="m-0 grid list-none gap-3 p-0">
          {departments.map((dept) => (
            <li key={dept.id}>
              <Card className="p-4">
                {editingId === dept.id ? (
                  <form
                    onSubmit={handleSaveEdit}
                    className="flex flex-wrap items-end gap-3"
                    aria-label={`Edit ${dept.name}`}
                  >
                    <Input
                      id={`edit-name-${dept.id}`}
                      label="Name"
                      aria-label="Edit department name"
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      required
                      containerClassName="min-w-[160px] flex-1"
                    />
                    <Input
                      id={`edit-description-${dept.id}`}
                      label="Description"
                      aria-label="Edit department description"
                      value={editDescription}
                      onChange={(e) => setEditDescription(e.target.value)}
                      containerClassName="min-w-[200px] flex-[2]"
                    />
                    <div className="flex gap-2">
                      <Button type="submit" size="sm">
                        Save
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => setEditingId(null)}
                      >
                        Cancel
                      </Button>
                    </div>
                  </form>
                ) : (
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <p className="m-0 font-semibold text-ink">{dept.name}</p>
                      <p className="mb-0 mt-1 text-sm text-ink-secondary">
                        {dept.description || 'No description'}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => startEdit(dept)}
                      >
                        Edit
                      </Button>
                      <Button
                        type="button"
                        variant="danger"
                        size="sm"
                        onClick={() => handleDelete(dept)}
                      >
                        Delete
                      </Button>
                    </div>
                  </div>
                )}
              </Card>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
