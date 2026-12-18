'use strict';

const { consume } = require('@civic-link/event-contracts');
const { logger } = require('@civic-link/service-kit');
const { handleReportStatusChanged } = require('../../services/analytics.service');

const log = logger('analytics-service');

/**
 * Start the report.status_changed consumer.
 * @param {Object} deps
 * @param {import('pg').Pool} deps.pool
 * @param {Object} deps.connection - amqplib connection
 */
async function createReportStatusChangedConsumer({ pool, connection }) {
  return consume({
    connection,
    service: 'analytics-service',
    routingKey: 'report.status_changed',
    handler: async (envelope) => {
      const outcome = await handleReportStatusChanged({ pool, envelope });
      log.info({ eventId: envelope.eventId, ...outcome }, 'report.status_changed processed');
    },
  });
}

module.exports = { createReportStatusChangedConsumer };
