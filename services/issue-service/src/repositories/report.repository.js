'use strict';

/**
 * Report repository — all SQL touching the reports table.
 */

/**
 * Insert a new report inside the caller's transaction.
 * @param {import('pg').PoolClient} client
 * @param {Object} data
 * @returns {Promise<Object>} Raw reports row
 */
async function create(client, data) {
  const {
    reportId,
    citizenId,
    title,
    description,
    categoryId,
    latitude,
    longitude,
    addressText,
    photoUrl,
    thumbUrl,
  } = data;

  const { rows } = await client.query(
    `INSERT INTO reports
       (id, citizen_id, title, description, category_id, latitude, longitude,
        address_text, photo_url, thumb_url, status)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'Submitted')
     RETURNING *`,
    [
      reportId,
      citizenId,
      title,
      description,
      categoryId,
      latitude,
      longitude,
      addressText ?? null,
      photoUrl ?? null,
      thumbUrl ?? null,
    ]
  );
  return rows[0];
}

/**
 * Find a report by id, joined with its category name.
 * @param {import('pg').Pool} db
 * @param {string} reportId
 * @returns {Promise<Object|null>}
 */
async function findById(db, reportId) {
  const { rows } = await db.query(
    `SELECT r.*, c.name AS category
     FROM reports r
     LEFT JOIN categories c ON c.id = r.category_id
     WHERE r.id = $1`,
    [reportId]
  );
  return rows[0] || null;
}

/**
 * Builds role-scoped WHERE conditions and bound parameters for listing reports.
 *  - citizen: own reports only
 *  - officer: reports assigned to the officer's department only (none if no department)
 *  - admin:   all reports
 * @param {Object} options
 * @returns {{ conditions: string[], params: Array }}
 */
function buildListFilters({ user, status, category, from, to }) {
  const conditions = [];
  const params = [];

  function add(condition, value) {
    params.push(value);
    conditions.push(condition.replace('?', `$${params.length}`));
  }

  if (user.role === 'admin') {
    // Administrators can see every report; no scope condition is added.
  } else if (user.role === 'citizen') {
    if (user.sub) {
      add('r.citizen_id = ?', user.sub);
    } else {
      conditions.push('FALSE');
    }
  } else if (user.role === 'officer') {
    // Read-only department scoping uses the JWT departmentId claim (Req 15.4).
    if (user.departmentId) {
      add('r.department_id = ?', user.departmentId);
    } else {
      conditions.push('FALSE');
    }
  } else {
    // Default deny: unknown roles must never see reports.
    conditions.push('FALSE');
  }

  if (status) add('r.status = ?', status);
  if (category) add('c.name = ?', category);
  if (from) add('r.created_at >= ?', from);
  if (to) add('r.created_at <= ?', to);

  return { conditions, params };
}

/**
 * List reports with role scoping, filters and pagination.
 * @param {import('pg').Pool} pool
 * @param {Object} options
 * @returns {Promise<{ rows: Object[], total: number }>}
 */
async function list(pool, { user, status, category, from, to, page, limit }) {
  const { conditions, params } = buildListFilters({ user, status, category, from, to });
  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const offset = (page - 1) * limit;

  const countResult = await pool.query(
    `SELECT COUNT(*)::int AS total
     FROM reports r
     LEFT JOIN categories c ON c.id = r.category_id
     ${whereClause}`,
    params
  );

  const { rows } = await pool.query(
    `SELECT r.*, c.name AS category
     FROM reports r
     LEFT JOIN categories c ON c.id = r.category_id
     ${whereClause}
     ORDER BY r.created_at DESC, r.id DESC
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, limit, offset]
  );

  return { rows, total: countResult.rows[0].total };
}

/**
 * Apply a status_changed event only when it is newer than the stored status event.
 * @param {import('pg').PoolClient} client
 * @param {{ reportId: string, status: string, occurredAt: string }} data
 * @returns {Promise<boolean>} true when the row was updated
 */
async function updateStatusIfNewer(client, { reportId, status, occurredAt }) {
  const { rowCount } = await client.query(
    `UPDATE reports
     SET status = $1, status_event_at = $2, updated_at = NOW()
     WHERE id = $3
       AND (status_event_at IS NULL OR status_event_at < $2)`,
    [status, occurredAt, reportId]
  );
  return rowCount > 0;
}

/**
 * Apply a report.assigned event only when it is newer than the stored assignment event.
 * @param {import('pg').PoolClient} client
 * @param {{ reportId: string, departmentId: string, officerId: string|null, occurredAt: string }} data
 * @returns {Promise<boolean>} true when the row was updated
 */
async function updateAssignmentIfNewer(client, { reportId, departmentId, officerId, occurredAt }) {
  const { rowCount } = await client.query(
    `UPDATE reports
     SET department_id = $1, officer_id = $2, assignment_event_at = $3, updated_at = NOW()
     WHERE id = $4
       AND (assignment_event_at IS NULL OR assignment_event_at < $3)`,
    [departmentId, officerId || null, occurredAt, reportId]
  );
  return rowCount > 0;
}

module.exports = {
  create,
  findById,
  buildListFilters,
  list,
  updateStatusIfNewer,
  updateAssignmentIfNewer,
};
