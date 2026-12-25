import React, { useState, useEffect, useCallback } from 'react';
import api from '../services/api.js';
import { apiErrorMessage, statusCode } from '../utils/apiError.js';

export default function AdminDepartmentsPage() {
  const [departments, setDepartments] = useState([]);
  const [loading, setLoading] = useState(false);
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

  const inputStyle = {
    padding: '0.4rem 0.6rem',
    borderRadius: '0.4rem',
    border: '1px solid #D1D5DB',
    fontSize: '0.875rem',
  };

  return (
    <div style={{ padding: '1.5rem', maxWidth: '900px', margin: '0 auto' }}>
      <h1 style={{ fontSize: '1.5rem', fontWeight: 700, marginBottom: '1.5rem' }}>Departments</h1>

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

      {/* Create form */}
      <form
        onSubmit={handleCreate}
        style={{
          display: 'flex',
          gap: '0.75rem',
          flexWrap: 'wrap',
          alignItems: 'flex-end',
          marginBottom: '2rem',
          padding: '1rem',
          border: '1px solid #E5E7EB',
          borderRadius: '0.75rem',
          backgroundColor: '#fff',
        }}
      >
        <label style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
          Name
          <input
            aria-label="Department name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            style={inputStyle}
            required
          />
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', flexGrow: 1 }}>
          Description
          <input
            aria-label="Department description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            style={inputStyle}
          />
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
          {saving ? 'Creating…' : 'Add Department'}
        </button>
      </form>

      {loading ? (
        <p>Loading…</p>
      ) : departments.length === 0 ? (
        <p style={{ color: '#6B7280' }}>No departments yet. Create the first one above.</p>
      ) : (
        <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: '0.75rem' }}>
          {departments.map((dept) => (
            <li
              key={dept.id}
              style={{
                border: '1px solid #E5E7EB',
                borderRadius: '0.75rem',
                padding: '1rem 1.25rem',
                backgroundColor: '#fff',
              }}
            >
              {editingId === dept.id ? (
                <form
                  onSubmit={handleSaveEdit}
                  style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}
                >
                  <input
                    aria-label="Edit department name"
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    style={inputStyle}
                    required
                  />
                  <input
                    aria-label="Edit department description"
                    value={editDescription}
                    onChange={(e) => setEditDescription(e.target.value)}
                    style={{ ...inputStyle, flexGrow: 1 }}
                  />
                  <button
                    type="submit"
                    style={{
                      backgroundColor: '#2563EB',
                      color: '#fff',
                      padding: '0.4rem 1rem',
                      borderRadius: '0.4rem',
                      border: 'none',
                      fontWeight: 600,
                    }}
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingId(null)}
                    style={{
                      padding: '0.4rem 1rem',
                      borderRadius: '0.4rem',
                      border: '1px solid #D1D5DB',
                    }}
                  >
                    Cancel
                  </button>
                </form>
              ) : (
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem' }}>
                  <div>
                    <p style={{ margin: 0, fontWeight: 600, color: '#111827' }}>{dept.name}</p>
                    <p style={{ margin: '0.25rem 0 0', color: '#6B7280', fontSize: '0.875rem' }}>
                      {dept.description || 'No description'}
                    </p>
                  </div>
                  <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                    <button type="button" onClick={() => startEdit(dept)} style={inputStyle}>
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(dept)}
                      style={{ ...inputStyle, color: '#9F1239' }}
                    >
                      Delete
                    </button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
