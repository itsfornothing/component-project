'use strict';

/**
 * Upsert an officer row (insert or update).
 * Only updates if the incoming event is newer than the stored event_at.
 *
 * @param {import('pg').PoolClient} client
 * @param {{ userId: string, departmentId: string|null, isActive: boolean, eventAt: string }} data
 * @returns {Promise<void>}
 */
async function upsert(client, { userId, departmentId, isActive, eventAt }) {
  await client.query(
    `INSERT INTO officers (user_id, department_id, is_active, event_at, updated_at)
     VALUES ($1, $2, $3, $4, NOW())
     ON CONFLICT (user_id) DO UPDATE
       SET department_id = EXCLUDED.department_id,
           is_active     = EXCLUDED.is_active,
           event_at      = EXCLUDED.event_at,
           updated_at    = NOW()
       WHERE officers.event_at IS NULL
          OR officers.event_at < EXCLUDED.event_at`,
    [userId, departmentId || null, isActive, eventAt]
  );
}

/**
 * Find an officer by user ID.
 * @param {import('pg').Pool|import('pg').PoolClient} client
 * @param {string} userId
 * @returns {Promise<Object|null>}
 */
async function findById(client, userId) {
  const { rows } = await client.query(
    `SELECT user_id, department_id, is_active, event_at FROM officers WHERE user_id = $1`,
    [userId]
  );
  return rows.length > 0 ? rows[0] : null;
}

module.exports = { upsert, findById };
