'use strict';

const { consume } = require('@civic-link/event-contracts');
const { logger } = require('@civic-link/service-kit');
const { handleReportAssigned } = require('../../services/analytics.service');

const log = logger('analytics-service');

/**
 * Start the report.assigned consumer.
 * @param {Object} deps
 * @param {import('pg').Pool} deps.pool
 * @param {Object} deps.connection - amqplib connection
 */
async function createReportAssignedConsumer({ pool, connection }) {
  return consume({
    connection,
    service: 'analytics-service',
    routingKey: 'report.assigned',
    handler: async (envelope) => {
      const outcome = await handleReportAssigned({ pool, envelope });
      log.info({ eventId: envelope.eventId, ...outcome }, 'report.assigned processed');
    },
  });
}

module.exports = { createReportAssignedConsumer };
