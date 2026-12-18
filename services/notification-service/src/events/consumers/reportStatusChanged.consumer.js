'use strict';

const { consume } = require('@civic-link/event-contracts');
const { logger } = require('@civic-link/service-kit');
const { handleReportStatusChanged } = require('../../services/notification.service');

const log = logger('notification-service');

/**
 * Start the report.status_changed consumer.
 * @param {Object} deps
 * @param {import('pg').Pool} deps.pool
 * @param {Object} deps.connection - amqplib connection
 * @param {Object} [deps.transporter] - Optional nodemailer transporter (for tests)
 */
async function createReportStatusChangedConsumer({ pool, connection, transporter }) {
  return consume({
    connection,
    service: 'notification-service',
    routingKey: 'report.status_changed',
    handler: async (envelope) => {
      const outcome = await handleReportStatusChanged({ pool, envelope, transporter });
      log.info({ eventId: envelope.eventId, ...outcome }, 'report.status_changed processed');
    },
  });
}

module.exports = { createReportStatusChangedConsumer };
