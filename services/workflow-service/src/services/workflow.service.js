'use strict';

const { z } = require('zod');
const { HttpError, setAuthorization } = require('@civic-link/service-kit');
const { enqueue } = require('@civic-link/event-contracts');
const departmentRepo = require('../repositories/department.repository');
const workflowRepo = require('../repositories/workflow.repository');

/**
 * Valid status transitions.
 * Resolved and Rejected are terminal — no outgoing transitions.
 */
const TRANSITIONS = {
  Submitted: ['Assigned', 'Rejected'],
  Assigned: ['InProgress', 'Rejected'],
  InProgress: ['Resolved', 'Assigned'],
};

/**
 * Returns true if the transition from → to is allowed.
 * @param {string} from
 * @param {string} to
 * @returns {boolean}
 */
function isValidTransition(from, to) {
  const allowed = TRANSITIONS[from];
  if (!allowed) return false;
  return allowed.includes(to);
}

const reportIdSchema = z.string().uuid();

const assignBodySchema = z.object({
  departmentId: z.string().uuid('departmentId must be a UUID'),
  // OpenAPI marks officerId nullable; null is equivalent to omitting it.
  officerId: z.string().uuid('officerId must be a UUID').nullish(),
});

const statusBodySchema = z.object({
  toStatus: z.enum(['Submitted', 'Assigned', 'InProgress', 'Resolved', 'Rejected'], {
    errorMap: () => ({ message: 'toStatus is invalid' }),
  }),
  // OpenAPI marks note nullable; null is equivalent to no note.
  note: z.string().nullish(),
});

/**
 * Validate a report ID path parameter and throw a 404 when malformed so that
 * Postgres never receives an invalid UUID (which would surface as a 500).
 * @param {string} reportId
 */
function parseReportId(reportId) {
  if (!reportIdSchema.safeParse(reportId).success) {
    throw new HttpError(404, 'NOT_FOUND', 'Report not found');
  }
  return reportId;
}

/**
 * POST /workflow/reports/:id/assign — admin only.
 *
 * @param {Object} params
 * @param {import('pg').Pool} params.pool
 * @param {string} params.reportId
 * @param {Object} params.body
 * @param {Object} params.user   - { sub, role }
 * @param {string} params.authHeader - forwarded Authorization header
 * @param {Object} params.issueHttpClient - Axios instance for issue-service
 * @returns {Promise<Object>} new assignment row
 */
async function assignReport({ pool, reportId, body, user, authHeader, issueHttpClient }) {
  reportId = parseReportId(reportId);
  const { departmentId, officerId = null } = assignBodySchema.parse(body);

  // Forward the caller's Authorization header via ALS so httpClient picks it up
  if (authHeader) {
    setAuthorization(authHeader);
  }

  // Fetch report from issue-service to confirm it exists
  let issueReport;
  try {
    const response = await issueHttpClient.get(`/reports/${reportId}`);
    issueReport = response.data;
  } catch (err) {
    if (err.response && err.response.status === 404) {
      throw new HttpError(404, 'NOT_FOUND', 'Report not found');
    }
    // Network error, timeout, or 503
    throw new HttpError(503, 'SERVICE_UNAVAILABLE', 'Issue service is unavailable');
  }

  // Pre-seed report_cache before taking the row lock. The issue-service status
  // is authoritative when no cached row exists yet (e.g. consumer lag), so a
  // Resolved/Rejected report cannot be reassigned just because the cache is empty.
  await workflowRepo.upsertReportCache(pool, {
    reportId,
    citizenId: issueReport.citizenId || issueReport.citizen_id,
    category: issueReport.category,
    status: issueReport.status || 'Submitted',
  });

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Lock the cache row
    const cached = await workflowRepo.findReportCache(client, reportId, true);

    // Guard: Resolved/Rejected cannot be (re)assigned
    if (cached.status === 'Resolved' || cached.status === 'Rejected') {
      throw new HttpError(
        409,
        'CANNOT_ASSIGN',
        `Cannot assign a report with status ${cached.status}`
      );
    }

    // Validate department exists
    const department = await departmentRepo.findById(client, departmentId);
    if (!department) {
      throw new HttpError(422, 'VALIDATION_ERROR', 'Department not found');
    }

    // Validate officer (if provided)
    if (officerId) {
      const officer = await workflowRepo.findOfficer(client, officerId);
      if (!officer || !officer.is_active || officer.department_id !== departmentId) {
        throw new HttpError(
          422,
          'OFFICER_INVALID',
          'Officer not found, is inactive, or does not belong to the specified department'
        );
      }
    }

    // Expire previous assignments
    await workflowRepo.expireAssignments(client, reportId);

    // Create new assignment
    const assignment = await workflowRepo.insertAssignment(client, {
      reportId,
      departmentId,
      officerId: officerId || null,
      assignedBy: user.sub,
    });

    // Update report_cache department
    await workflowRepo.updateReportDepartment(client, reportId, departmentId);

    // Enqueue report.assigned
    await enqueue(client, 'report.assigned', {
      reportId,
      citizenId: cached.citizen_id,
      departmentId,
      departmentName: department.name,
      officerId: officerId || null,
      assignedBy: user.sub,
    });

    // Auto-transition status if Submitted or InProgress
    const fromStatus = cached.status;
    if (fromStatus === 'Submitted' || fromStatus === 'InProgress') {
      const toStatus = 'Assigned';
      await workflowRepo.updateReportStatus(client, reportId, toStatus);
      await workflowRepo.insertStatusHistory(client, {
        reportId,
        fromStatus,
        toStatus,
        changedBy: user.sub,
        note: null,
      });
      await enqueue(client, 'report.status_changed', {
        reportId,
        citizenId: cached.citizen_id,
        fromStatus,
        toStatus,
        changedBy: user.sub,
        note: null,
        viaAssignment: true,
      });
    }

    await client.query('COMMIT');
    return assignment;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

/**
 * POST /workflow/reports/:id/status — officer or admin.
 *
 * @param {Object} params
 * @param {import('pg').Pool} params.pool
 * @param {string} params.reportId
 * @param {Object} params.body
 * @param {Object} params.user   - { sub, role }
 * @returns {Promise<Object>} status_history row
 */
async function changeStatus({ pool, reportId, body, user }) {
  reportId = parseReportId(reportId);
  const { toStatus, note } = statusBodySchema.parse(body);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Lock the cache row
    const cached = await workflowRepo.findReportCache(client, reportId, true);
    if (!cached) {
      throw new HttpError(404, 'NOT_FOUND', 'Report not found');
    }

    const fromStatus = cached.status;

    // Validate transition
    if (!isValidTransition(fromStatus, toStatus)) {
      throw new HttpError(
        409,
        'INVALID_TRANSITION',
        `Transition from ${fromStatus} to ${toStatus} is not allowed`
      );
    }

    // Officer authorization check
    if (user.role === 'officer') {
      const assignment = await workflowRepo.findCurrentAssignment(client, reportId);
      let authorized = false;

      if (assignment && assignment.officer_id === user.sub) {
        authorized = true;
      } else {
        // Check if officer belongs to same department as current assignment
        const officer = await workflowRepo.findOfficer(client, user.sub);
        if (officer && assignment && officer.department_id === assignment.department_id) {
          authorized = true;
        }
      }

      if (!authorized) {
        throw new HttpError(403, 'FORBIDDEN', 'You are not authorized to update this report');
      }
    }

    // Resolved/Rejected require a non-empty note
    if ((toStatus === 'Resolved' || toStatus === 'Rejected') && (!note || !note.trim())) {
      throw new HttpError(
        422,
        'NOTE_REQUIRED',
        'A note is required when resolving or rejecting a report'
      );
    }

    // Insert status history
    const historyRow = await workflowRepo.insertStatusHistory(client, {
      reportId,
      fromStatus,
      toStatus,
      changedBy: user.sub,
      note: note || null,
    });

    // Update cache
    await workflowRepo.updateReportStatus(client, reportId, toStatus);

    // Enqueue event
    await enqueue(client, 'report.status_changed', {
      reportId,
      citizenId: cached.citizen_id,
      fromStatus,
      toStatus,
      changedBy: user.sub,
      note: note || null,
      viaAssignment: false,
    });

    await client.query('COMMIT');
    return historyRow;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

/**
 * GET /workflow/reports/:id/history — owner, officer, or admin.
 *
 * @param {Object} params
 * @param {import('pg').Pool} params.pool
 * @param {string} params.reportId
 * @param {Object} params.user   - { sub, role }
 * @returns {Promise<Object[]>}
 */
async function getHistory({ pool, reportId, user }) {
  reportId = parseReportId(reportId);
  const cached = await workflowRepo.findReportCache(pool, reportId, false);

  if (!cached) {
    throw new HttpError(404, 'NOT_FOUND', 'Report not found');
  }

  // Citizens may only see their own reports
  if (user.role === 'citizen' && cached.citizen_id !== user.sub) {
    throw new HttpError(404, 'NOT_FOUND', 'Report not found');
  }

  return workflowRepo.getStatusHistory(pool, reportId);
}

/**
 * GET /workflow/queue — officer only.
 *
 * @param {Object} params
 * @param {import('pg').Pool} params.pool
 * @param {Object} params.user   - { sub, role }
 * @param {Object} params.query
 * @returns {Promise<{ queue: Object[], total: number, page: number, limit: number }>}
 */
async function getQueue({ pool, user, query }) {
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(query.limit, 10) || 20));

  // Get officer's department from local officers table
  const officer = await workflowRepo.findOfficer(pool, user.sub);
  const officerDeptId = officer ? officer.department_id : null;

  const { queue, total } = await workflowRepo.getOfficerQueue(pool, {
    officerUserId: user.sub,
    officerDeptId,
    page,
    limit,
  });

  return { queue, total, page, limit };
}

module.exports = {
  TRANSITIONS,
  isValidTransition,
  assignReport,
  changeStatus,
  getHistory,
  getQueue,
};
