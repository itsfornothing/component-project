'use strict';

/**
 * Repository for report_facts table queries.
 */

/**
 * Build a WHERE clause + params array from filter options.
 * @param {Object} filters
 * @param {string|undefined} filters.from
 * @param {string|undefined} filters.to
 * @param {string|undefined} filters.category
 * @param {string|undefined} filters.departmentId
 * @param {string|undefined} filters.status
 * @param {string|undefined} filters.forceDepartmentId - Force department scope (officer role)
 * @returns {{ where: string, params: any[], nextIndex: number }}
 */
function buildWhereClause(filters, startIndex = 1) {
  const { from, to, category, departmentId, status, forceDepartmentId, denyAll } = filters;
  const conditions = [];
  const params = [];
  let idx = startIndex;

  // Officer without a department claim sees no rows (never unscoped data)
  if (denyAll) {
    conditions.push('1 = 0');
  }

  // Officer scope: always restrict to their department
  const effectiveDeptId = forceDepartmentId || (denyAll ? undefined : departmentId);
  if (effectiveDeptId) {
    conditions.push(`department_id = $${idx++}`);
    params.push(effectiveDeptId);
  }

  if (category) {
    conditions.push(`category = $${idx++}`);
    params.push(category);
  }

  if (status) {
    conditions.push(`status = $${idx++}`);
    params.push(status);
  }

  if (from) {
    conditions.push(`created_at >= $${idx++}`);
    params.push(from);
  }

  if (to) {
    conditions.push(`created_at <= $${idx++}`);
    params.push(to);
  }

  const where = conditions.length > 0 ? 'WHERE ' + conditions.join(' AND ') : '';
  return { where, params, nextIndex: idx };
}

/**
 * Map a snake_case DB row to camelCase for API responses.
 */
function mapRow(r) {
  return {
    reportId: r.report_id,
    citizenId: r.citizen_id,
    category: r.category,
    title: r.title,
    status: r.status,
    departmentId: r.department_id,
    departmentName: r.department_name,
    createdAt: r.created_at ? new Date(r.created_at).toISOString() : null,
    assignedAt: r.assigned_at ? new Date(r.assigned_at).toISOString() : null,
    resolvedAt: r.resolved_at ? new Date(r.resolved_at).toISOString() : null,
    latitude: r.latitude !== undefined ? r.latitude : null,
    longitude: r.longitude !== undefined ? r.longitude : null,
  };
}

/**
 * Fetch a single report_facts row by report_id.
 * @param {import('pg').Pool} pool
 * @param {string} reportId
 */
async function findByReportId(pool, reportId) {
  const { rows } = await pool.query('SELECT * FROM report_facts WHERE report_id = $1', [reportId]);
  return rows[0] || null;
}

/**
 * Compute summary aggregations.
 * Returns counts by status, by category, by department, and avgResolutionHours.
 * @param {import('pg').Pool} pool
 * @param {Object} filters
 */
async function getSummary(pool, filters) {
  const { where, params } = buildWhereClause(filters);

  // Counts by status
  const { rows: statusRows } = await pool.query(
    `SELECT status, COUNT(*) AS count FROM report_facts ${where} GROUP BY status ORDER BY status`,
    params
  );

  // Counts by category
  const { rows: categoryRows } = await pool.query(
    `SELECT category, COUNT(*) AS count FROM report_facts ${where} GROUP BY category ORDER BY category`,
    params
  );

  // Counts by department
  const { rows: deptRows } = await pool.query(
    `SELECT department_id, department_name, COUNT(*) AS count
     FROM report_facts ${where}
     GROUP BY department_id, department_name
     ORDER BY department_name`,
    params
  );

  // Average resolution time (hours)
  const resolutionWhere = where
    ? where + ' AND resolved_at IS NOT NULL AND created_at IS NOT NULL'
    : 'WHERE resolved_at IS NOT NULL AND created_at IS NOT NULL';

  const { rows: resRows } = await pool.query(
    `SELECT EXTRACT(EPOCH FROM AVG(resolved_at - created_at)) / 3600 AS avg_hours
     FROM report_facts ${resolutionWhere}`,
    params
  );

  const avgResolutionHours =
    resRows[0] && resRows[0].avg_hours !== null ? parseFloat(resRows[0].avg_hours) : null;

  return {
    byStatus: statusRows.map((r) => ({ status: r.status, count: parseInt(r.count, 10) })),
    byCategory: categoryRows.map((r) => ({ category: r.category, count: parseInt(r.count, 10) })),
    byDepartment: deptRows.map((r) => ({
      departmentId: r.department_id,
      departmentName: r.department_name,
      count: parseInt(r.count, 10),
    })),
    avgResolutionHours,
  };
}

/**
 * Paginated list of report_facts.
 * @param {import('pg').Pool} pool
 * @param {Object} filters
 * @param {number} page
 * @param {number} limit
 */
async function listReports(pool, filters, page, limit) {
  const { where, params, nextIndex } = buildWhereClause(filters);

  const offset = (page - 1) * limit;
  const dataParams = [...params, limit, offset];

  const { rows: rawRows } = await pool.query(
    `SELECT report_id, citizen_id, category, title, status,
            department_id, department_name,
            created_at, assigned_at, resolved_at,
            latitude, longitude,
            submitted_event_at, status_event_at, assignment_event_at
     FROM report_facts
     ${where}
     ORDER BY created_at DESC NULLS LAST
     LIMIT $${nextIndex} OFFSET $${nextIndex + 1}`,
    dataParams
  );

  const { rows: countRows } = await pool.query(
    `SELECT COUNT(*) AS total FROM report_facts ${where}`,
    params
  );

  const total = parseInt(countRows[0].total, 10);
  const rows = rawRows.map(mapRow);

  return { rows, total, page, limit };
}

/**
 * Fetch up to `cap` report_facts rows for export.
 * @param {import('pg').Pool} pool
 * @param {Object} filters
 * @param {number} cap
 */
async function listReportsForExport(pool, filters, cap) {
  const { where, params, nextIndex } = buildWhereClause(filters);

  const { rows: rawRows } = await pool.query(
    `SELECT report_id, category, title, status,
            department_id, department_name,
            created_at, assigned_at, resolved_at,
            latitude, longitude
     FROM report_facts
     ${where}
     ORDER BY created_at DESC NULLS LAST
     LIMIT $${nextIndex}`,
    [...params, cap]
  );

  return rawRows.map(mapRow);
}

module.exports = {
  findByReportId,
  getSummary,
  listReports,
  listReportsForExport,
};
