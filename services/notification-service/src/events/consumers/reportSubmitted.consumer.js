'use strict';

const { consume } = require('@civic-link/event-contracts');
const { logger } = require('@civic-link/service-kit');
const { handleReportSubmitted } = require('../../services/notification.service');

const log = logger('notification-service');

/**
 * Start the report.submitted consumer.
 * @param {Object} deps
 * @param {import('pg').Pool} deps.pool
 * @param {Object} deps.connection - amqplib connection
 * @param {Object} [deps.transporter] - Optional nodemailer transporter (for tests)
 */
async function createReportSubmittedConsumer({ pool, connection, transporter }) {
  return consume({
    connection,
    service: 'notification-service',
    routingKey: 'report.submitted',
    handler: async (envelope) => {
      const outcome = await handleReportSubmitted({ pool, envelope, transporter });
      log.info({ eventId: envelope.eventId, ...outcome }, 'report.submitted processed');
    },
  });
}

module.exports = { createReportSubmittedConsumer };
