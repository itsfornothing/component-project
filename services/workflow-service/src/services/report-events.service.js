'use strict';

const { processOnce } = require('@civic-link/event-contracts');
const workflowRepo = require('../repositories/workflow.repository');

/**
 * Handle report.submitted: insert into report_cache (ON CONFLICT DO NOTHING).
 *
 * @param {Object} params
 * @param {import('pg').Pool} params.pool
 * @param {Object} params.envelope
 * @returns {Promise<{ result: 'processed'|'duplicate' }>}
 */
async function handleReportSubmitted({ pool, envelope }) {
  const { reportId, citizenId, category } = envelope.data;

  const result = await processOnce(pool, envelope, async (client) => {
    await workflowRepo.upsertReportCache(client, { reportId, citizenId, category });
  });

  return { result };
}

module.exports = { handleReportSubmitted };
