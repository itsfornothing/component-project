'use strict';

const { consume } = require('@civic-link/event-contracts');
const { logger } = require('@civic-link/service-kit');
const { handleUserRegistered } = require('../../services/userContact.service');

const log = logger('notification-service');

/**
 * Start the user.registered consumer.
 * @param {Object} deps
 * @param {import('pg').Pool} deps.pool
 * @param {Object} deps.connection - amqplib connection
 * @param {Object} [deps.transporter] - Optional nodemailer transporter (for tests)
 */
async function createUserRegisteredConsumer({ pool, connection, transporter }) {
  return consume({
    connection,
    service: 'notification-service',
    routingKey: 'user.registered',
    handler: async (envelope) => {
      const outcome = await handleUserRegistered({ pool, envelope, transporter });
      log.info({ eventId: envelope.eventId, ...outcome }, 'user.registered processed');
    },
  });
}

module.exports = { createUserRegisteredConsumer };
