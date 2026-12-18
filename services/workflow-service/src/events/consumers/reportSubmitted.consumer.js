'use strict';

const { consume } = require('@civic-link/event-contracts');
const { logger } = require('@civic-link/service-kit');
const { handleReportSubmitted } = require('../../services/report-events.service');

const log = logger('workflow-service');

/**
 * Start the report.submitted consumer.
 * @param {Object} deps
 * @param {import('pg').Pool} deps.pool
 * @param {Object} deps.connection - amqplib connection
 */
async function createReportSubmittedConsumer({ pool, connection }) {
  return consume({
    connection,
    service: 'workflow-service',
    routingKey: 'report.submitted',
    handler: async (envelope) => {
      const outcome = await handleReportSubmitted({ pool, envelope });
      log.info({ eventId: envelope.eventId, ...outcome }, 'report.submitted processed');
    },
  });
}

module.exports = { createReportSubmittedConsumer };
