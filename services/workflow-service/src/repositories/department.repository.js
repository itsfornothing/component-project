'use strict';

/**
 * Find all departments.
 * @param {import('pg').Pool} pool
 * @returns {Promise<Object[]>}
 */
async function findAll(pool) {
  const { rows } = await pool.query(
    `SELECT id, name, description FROM departments ORDER BY name`
  );
  return rows;
}

/**
 * Find a department by ID.
 * @param {import('pg').Pool|import('pg').PoolClient} client
 * @param {string} id
 * @returns {Promise<Object|null>}
 */
async function findById(client, id) {
  const { rows } = await client.query(
    `SELECT id, name, description FROM departments WHERE id = $1`,
    [id]
  );
  return rows.length > 0 ? rows[0] : null;
}

/**
 * Create a new department.
 * @param {import('pg').PoolClient} client
 * @param {{ name: string, description?: string }} data
 * @returns {Promise<Object>}
 */
async function create(client, { name, description }) {
  const { rows } = await client.query(
    `INSERT INTO departments (name, description)
     VALUES ($1, $2)
     RETURNING id, name, description`,
    [name, description || null]
  );
  return rows[0];
}

/**
 * Update a department.
 * @param {import('pg').PoolClient} client
 * @param {string} id
 * @param {{ name?: string, description?: string }} data
 * @returns {Promise<Object|null>}
 */
async function update(client, id, { name, description }) {
  const updates = [];
  const params = [];
  let p = 0;

  if (name !== undefined) {
    p++;
    updates.push(`name = $${p}`);
    params.push(name);
  }
  if (description !== undefined) {
    p++;
    updates.push(`description = $${p}`);
    params.push(description);
  }

  if (updates.length === 0) return null;

  p++;
  params.push(id);

  const { rows } = await client.query(
    `UPDATE departments SET ${updates.join(', ')} WHERE id = $${p}
     RETURNING id, name, description`,
    params
  );
  return rows.length > 0 ? rows[0] : null;
}

/**
 * Delete a department. Returns false if it has active assignments or officers.
 * @param {import('pg').PoolClient} client
 * @param {string} id
 * @returns {Promise<{ deleted: boolean, reason?: string }>}
 */
async function remove(client, id) {
  // Check for current (active) assignments
  const { rows: assignmentRows } = await client.query(
    `SELECT 1 FROM assignments WHERE department_id = $1 AND is_current = TRUE LIMIT 1`,
    [id]
  );
  if (assignmentRows.length > 0) {
    return { deleted: false, reason: 'Department has active assignments' };
  }

  // Check for active officers in this department
  const { rows: officerRows } = await client.query(
    `SELECT 1 FROM officers WHERE department_id = $1 AND is_active = TRUE LIMIT 1`,
    [id]
  );
  if (officerRows.length > 0) {
    return { deleted: false, reason: 'Department has active officers' };
  }

  const { rowCount } = await client.query(`DELETE FROM departments WHERE id = $1`, [id]);
  return { deleted: rowCount > 0 };
}

module.exports = { findAll, findById, create, update, remove };
