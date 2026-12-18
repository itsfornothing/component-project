'use strict';

const { consume } = require('@civic-link/event-contracts');
const { logger } = require('@civic-link/service-kit');
const { handleUserUpdated } = require('../../services/userContact.service');

const log = logger('notification-service');

/**
 * Start the user.updated consumer.
 * @param {Object} deps
 * @param {import('pg').Pool} deps.pool
 * @param {Object} deps.connection - amqplib connection
 */
async function createUserUpdatedConsumer({ pool, connection }) {
  return consume({
    connection,
    service: 'notification-service',
    routingKey: 'user.updated',
    handler: async (envelope) => {
      const outcome = await handleUserUpdated({ pool, envelope });
      log.info({ eventId: envelope.eventId, ...outcome }, 'user.updated processed');
    },
  });
}

module.exports = { createUserUpdatedConsumer };
