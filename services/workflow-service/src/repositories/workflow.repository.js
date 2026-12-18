'use strict';

/**
 * Find a report_cache row, optionally locking it for update.
 * @param {import('pg').PoolClient} client
 * @param {string} reportId
 * @param {boolean} forUpdate
 * @returns {Promise<Object|null>}
 */
async function findReportCache(client, reportId, forUpdate = false) {
  const sql = forUpdate
    ? `SELECT * FROM report_cache WHERE report_id = $1 FOR UPDATE`
    : `SELECT * FROM report_cache WHERE report_id = $1`;
  const { rows } = await client.query(sql, [reportId]);
  return rows.length > 0 ? rows[0] : null;
}

/**
 * Insert a report_cache row (ON CONFLICT DO NOTHING).
 * @param {import('pg').PoolClient|import('pg').Pool} client
 * @param {{ reportId: string, citizenId: string, category: string, status?: string }} data
 */
async function upsertReportCache(client, { reportId, citizenId, category, status }) {
  await client.query(
    `INSERT INTO report_cache (report_id, citizen_id, category, status)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (report_id) DO NOTHING`,
    [reportId, citizenId, category, status || 'Submitted']
  );
}

/**
 * Update report_cache status.
 * @param {import('pg').PoolClient} client
 * @param {string} reportId
 * @param {string} status
 */
async function updateReportStatus(client, reportId, status) {
  await client.query(`UPDATE report_cache SET status = $1 WHERE report_id = $2`, [
    status,
    reportId,
  ]);
}

/**
 * Update report_cache department_id.
 * @param {import('pg').PoolClient} client
 * @param {string} reportId
 * @param {string} departmentId
 */
async function updateReportDepartment(client, reportId, departmentId) {
  await client.query(`UPDATE report_cache SET department_id = $1 WHERE report_id = $2`, [
    departmentId,
    reportId,
  ]);
}

/**
 * Set is_current = FALSE on all current assignments for a report.
 * @param {import('pg').PoolClient} client
 * @param {string} reportId
 */
async function expireAssignments(client, reportId) {
  await client.query(
    `UPDATE assignments SET is_current = FALSE WHERE report_id = $1 AND is_current = TRUE`,
    [reportId]
  );
}

/**
 * Insert a new assignment.
 * @param {import('pg').PoolClient} client
 * @param {{ reportId: string, departmentId: string, officerId: string|null, assignedBy: string }} data
 * @returns {Promise<Object>}
 */
async function insertAssignment(client, { reportId, departmentId, officerId, assignedBy }) {
  const { rows } = await client.query(
    `INSERT INTO assignments (report_id, department_id, officer_id, assigned_by)
     VALUES ($1, $2, $3, $4)
     RETURNING id, report_id, department_id, officer_id, assigned_by, assigned_at, is_current`,
    [reportId, departmentId, officerId || null, assignedBy]
  );
  return rows[0];
}

/**
 * Find the current assignment for a report.
 * @param {import('pg').PoolClient|import('pg').Pool} client
 * @param {string} reportId
 * @returns {Promise<Object|null>}
 */
async function findCurrentAssignment(client, reportId) {
  const { rows } = await client.query(
    `SELECT * FROM assignments WHERE report_id = $1 AND is_current = TRUE LIMIT 1`,
    [reportId]
  );
  return rows.length > 0 ? rows[0] : null;
}

/**
 * Insert a status_history row.
 * @param {import('pg').PoolClient} client
 * @param {{ reportId: string, fromStatus: string, toStatus: string, changedBy: string, note: string|null }} data
 * @returns {Promise<Object>}
 */
async function insertStatusHistory(client, { reportId, fromStatus, toStatus, changedBy, note }) {
  const { rows } = await client.query(
    `INSERT INTO status_history (report_id, from_status, to_status, changed_by, note)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id, report_id, from_status, to_status, changed_by, note, changed_at`,
    [reportId, fromStatus, toStatus, changedBy, note || null]
  );
  return rows[0];
}

/**
 * Get status history for a report ordered by changed_at ASC.
 * @param {import('pg').Pool|import('pg').PoolClient} client
 * @param {string} reportId
 * @returns {Promise<Object[]>}
 */
async function getStatusHistory(client, reportId) {
  const { rows } = await client.query(
    `SELECT id, report_id, from_status, to_status, changed_by, note, changed_at
     FROM status_history WHERE report_id = $1 ORDER BY changed_at ASC`,
    [reportId]
  );
  return rows;
}

/**
 * Find an officer by userId.
 * @param {import('pg').Pool|import('pg').PoolClient} client
 * @param {string} userId
 * @returns {Promise<Object|null>}
 */
async function findOfficer(client, userId) {
  const { rows } = await client.query(
    `SELECT user_id, department_id, is_active FROM officers WHERE user_id = $1`,
    [userId]
  );
  return rows.length > 0 ? rows[0] : null;
}

/**
 * Get paginated officer queue.
 * @param {import('pg').Pool} pool
 * @param {{ officerUserId: string, officerDeptId: string|null, page: number, limit: number }} params
 * @returns {Promise<{ queue: Object[], total: number }>}
 */
async function getOfficerQueue(pool, { officerUserId, officerDeptId, page, limit }) {
  const offset = (page - 1) * limit;

  const baseCondition = officerDeptId
    ? `a.officer_id = $1 OR (a.officer_id IS NULL AND a.department_id = $2::uuid)`
    : `a.officer_id = $1`;

  const params = officerDeptId ? [officerUserId, officerDeptId] : [officerUserId];
  const countParams = [...params];
  const rowParams = [...params, limit, offset];

  const { rows: countRows } = await pool.query(
    `SELECT COUNT(*) FROM assignments a
     JOIN report_cache rc ON a.report_id = rc.report_id
     WHERE a.is_current = TRUE AND (${baseCondition})`,
    countParams
  );
  const total = parseInt(countRows[0].count, 10);

  const { rows: queue } = await pool.query(
    `SELECT a.id AS assignment_id, a.report_id, a.department_id, a.officer_id,
            a.assigned_by, a.assigned_at, rc.citizen_id, rc.category, rc.status
     FROM assignments a
     JOIN report_cache rc ON a.report_id = rc.report_id
     WHERE a.is_current = TRUE AND (${baseCondition})
     ORDER BY a.assigned_at DESC
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    rowParams
  );

  return { queue, total };
}

module.exports = {
  findReportCache,
  upsertReportCache,
  updateReportStatus,
  updateReportDepartment,
  expireAssignments,
  insertAssignment,
  findCurrentAssignment,
  insertStatusHistory,
  getStatusHistory,
  findOfficer,
  getOfficerQueue,
};
