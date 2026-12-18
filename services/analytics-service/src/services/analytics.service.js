'use strict';

const { processOnce } = require('@civic-link/event-contracts');

/**
 * Handle report.submitted event.
 * Upserts report_facts with the submitted fields; uses submitted_event_at to
 * guard against out-of-order redelivery.
 *
 * @param {Object} deps
 * @param {import('pg').Pool} deps.pool
 * @param {Object} deps.envelope
 */
async function handleReportSubmitted({ pool, envelope }) {
  const result = await processOnce(pool, envelope, async (client) => {
    const { reportId, citizenId, category, title, latitude, longitude, createdAt } = envelope.data;
    const occurredAt = envelope.occurredAt;

    await client.query(
      `INSERT INTO report_facts
         (report_id, citizen_id, category, title, created_at, latitude, longitude, submitted_event_at, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'Submitted')
       ON CONFLICT (report_id) DO UPDATE SET
         citizen_id         = COALESCE(EXCLUDED.citizen_id, report_facts.citizen_id),
         category           = EXCLUDED.category,
         title              = EXCLUDED.title,
         created_at         = EXCLUDED.created_at,
         latitude           = EXCLUDED.latitude,
         longitude          = EXCLUDED.longitude,
         submitted_event_at = EXCLUDED.submitted_event_at
       WHERE report_facts.submitted_event_at IS NULL
          OR report_facts.submitted_event_at < EXCLUDED.submitted_event_at`,
      [reportId, citizenId, category, title, createdAt, latitude, longitude, occurredAt]
    );
  });

  return { result };
}

/**
 * Handle report.assigned event.
 * Upserts report_facts with assignment fields; guarded by assignment_event_at.
 *
 * @param {Object} deps
 * @param {import('pg').Pool} deps.pool
 * @param {Object} deps.envelope
 */
async function handleReportAssigned({ pool, envelope }) {
  const result = await processOnce(pool, envelope, async (client) => {
    const { reportId, citizenId, departmentId, departmentName } = envelope.data;
    const occurredAt = envelope.occurredAt;
    // report.assigned.v1 does not carry assignedAt; the event time is authoritative.
    const assignedAt = envelope.data.assignedAt || occurredAt;

    await client.query(
      `INSERT INTO report_facts
         (report_id, citizen_id, department_id, department_name, assigned_at, assignment_event_at)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (report_id) DO UPDATE SET
         citizen_id          = COALESCE(EXCLUDED.citizen_id, report_facts.citizen_id),
         department_id       = EXCLUDED.department_id,
         department_name     = EXCLUDED.department_name,
         assigned_at         = EXCLUDED.assigned_at,
         assignment_event_at = EXCLUDED.assignment_event_at
       WHERE report_facts.assignment_event_at IS NULL
          OR report_facts.assignment_event_at < EXCLUDED.assignment_event_at`,
      [reportId, citizenId, departmentId, departmentName, assignedAt, occurredAt]
    );
  });

  return { result };
}

/**
 * Handle report.status_changed event.
 * Upserts report_facts with the new status; sets resolved_at when toStatus
 * is 'Resolved'. Guarded by status_event_at.
 *
 * @param {Object} deps
 * @param {import('pg').Pool} deps.pool
 * @param {Object} deps.envelope
 */
async function handleReportStatusChanged({ pool, envelope }) {
  const result = await processOnce(pool, envelope, async (client) => {
    const { reportId, citizenId, toStatus } = envelope.data;
    const occurredAt = envelope.occurredAt;

    await client.query(
      `INSERT INTO report_facts
         (report_id, citizen_id, status, resolved_at, status_event_at)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (report_id) DO UPDATE SET
         citizen_id     = COALESCE(EXCLUDED.citizen_id, report_facts.citizen_id),
         status         = EXCLUDED.status,
         resolved_at    = CASE
                            WHEN EXCLUDED.status = 'Resolved' THEN EXCLUDED.status_event_at
                            ELSE report_facts.resolved_at
                          END,
         status_event_at = EXCLUDED.status_event_at
       WHERE report_facts.status_event_at IS NULL
          OR report_facts.status_event_at < EXCLUDED.status_event_at`,
      [reportId, citizenId, toStatus, toStatus === 'Resolved' ? occurredAt : null, occurredAt]
    );
  });

  return { result };
}

module.exports = {
  handleReportSubmitted,
  handleReportAssigned,
  handleReportStatusChanged,
};
