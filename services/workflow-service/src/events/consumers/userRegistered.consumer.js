'use strict';

const { consume } = require('@civic-link/event-contracts');
const { logger } = require('@civic-link/service-kit');
const { handleUserRegistered } = require('../../services/officer-events.service');

const log = logger('workflow-service');

/**
 * Start the user.registered consumer.
 * @param {Object} deps
 * @param {import('pg').Pool} deps.pool
 * @param {Object} deps.connection - amqplib connection
 */
async function createUserRegisteredConsumer({ pool, connection }) {
  return consume({
    connection,
    service: 'workflow-service',
    routingKey: 'user.registered',
    handler: async (envelope) => {
      const outcome = await handleUserRegistered({ pool, envelope });
      log.info({ eventId: envelope.eventId, ...outcome }, 'user.registered processed');
    },
  });
}

module.exports = { createUserRegisteredConsumer };
