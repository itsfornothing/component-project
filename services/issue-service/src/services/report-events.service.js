'use strict';

const { validate, processOnce } = require('@civic-link/event-contracts');
const reportRepository = require('../repositories/report.repository');

/**
 * Handle report.status_changed: update local status/status_event_at only if
 * the event's occurredAt is newer than the stored value.
 * @param {Object} params
 * @param {import('pg').Pool} params.pool
 * @param {Object} params.envelope
 * @returns {Promise<{ result: 'processed'|'duplicate', updated: boolean }>}
 */
async function handleReportStatusChanged({ pool, envelope }) {
  validate('report.status_changed', envelope.data);

  const { reportId, toStatus } = envelope.data;
  let updated = false;

  const result = await processOnce(pool, envelope, async (client) => {
    updated = await reportRepository.updateStatusIfNewer(client, {
      reportId,
      status: toStatus,
      occurredAt: envelope.occurredAt,
    });
  });

  return { result, updated };
}

/**
 * Handle report.assigned: update local department_id/officer_id and
 * assignment_event_at only if the event is newer than the stored value.
 * @param {Object} params
 * @param {import('pg').Pool} params.pool
 * @param {Object} params.envelope
 * @returns {Promise<{ result: 'processed'|'duplicate', updated: boolean }>}
 */
async function handleReportAssigned({ pool, envelope }) {
  validate('report.assigned', envelope.data);

  const { reportId, departmentId, officerId } = envelope.data;
  let updated = false;

  const result = await processOnce(pool, envelope, async (client) => {
    updated = await reportRepository.updateAssignmentIfNewer(client, {
      reportId,
      departmentId,
      officerId: officerId || null,
      occurredAt: envelope.occurredAt,
    });
  });

  return { result, updated };
}

module.exports = { handleReportStatusChanged, handleReportAssigned };
