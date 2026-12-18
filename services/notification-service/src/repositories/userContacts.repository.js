'use strict';

/**
 * Upsert a user contact row.
 * Only updates if the incoming event is newer than the stored event_at.
 *
 * @param {import('pg').PoolClient} client
 * @param {{ userId, email, fullName, role, departmentId, isActive, eventAt }} data
 */
async function upsert(client, { userId, email, fullName, role, departmentId, isActive, eventAt }) {
  await client.query(
    `INSERT INTO user_contacts (user_id, email, full_name, role, department_id, is_active, event_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (user_id) DO UPDATE
       SET email         = EXCLUDED.email,
           full_name     = EXCLUDED.full_name,
           role          = EXCLUDED.role,
           department_id = EXCLUDED.department_id,
           is_active     = EXCLUDED.is_active,
           event_at      = EXCLUDED.event_at
       WHERE user_contacts.event_at IS NULL
          OR user_contacts.event_at < EXCLUDED.event_at`,
    [userId, email, fullName || null, role, departmentId || null, isActive, eventAt || null]
  );
}

/**
 * Find a user contact by userId.
 * @param {import('pg').Pool|import('pg').PoolClient} client
 * @param {string} userId
 * @returns {Promise<Object|null>}
 */
async function findById(client, userId) {
  const { rows } = await client.query(
    `SELECT user_id, email, full_name, role, department_id, is_active
     FROM user_contacts
     WHERE user_id = $1`,
    [userId]
  );
  return rows.length > 0 ? rows[0] : null;
}

/**
 * Find all active officers in a given department.
 * @param {import('pg').Pool|import('pg').PoolClient} client
 * @param {string} departmentId
 * @returns {Promise<Object[]>}
 */
async function findActiveOfficersByDepartment(client, departmentId) {
  const { rows } = await client.query(
    `SELECT user_id, email, full_name, role, department_id, is_active
     FROM user_contacts
     WHERE department_id = $1
       AND role = 'officer'
       AND is_active = TRUE`,
    [departmentId]
  );
  return rows;
}

module.exports = { upsert, findById, findActiveOfficersByDepartment };
