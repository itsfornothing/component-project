'use strict';

const { consume } = require('@civic-link/event-contracts');
const { logger } = require('@civic-link/service-kit');
const { handleReportAssigned } = require('../../services/notification.service');

const log = logger('notification-service');

/**
 * Start the report.assigned consumer.
 * @param {Object} deps
 * @param {import('pg').Pool} deps.pool
 * @param {Object} deps.connection - amqplib connection
 * @param {Object} [deps.transporter] - Optional nodemailer transporter (for tests)
 */
async function createReportAssignedConsumer({ pool, connection, transporter }) {
  return consume({
    connection,
    service: 'notification-service',
    routingKey: 'report.assigned',
    handler: async (envelope) => {
      const outcome = await handleReportAssigned({ pool, envelope, transporter });
      log.info({ eventId: envelope.eventId, ...outcome }, 'report.assigned processed');
    },
  });
}

module.exports = { createReportAssignedConsumer };
