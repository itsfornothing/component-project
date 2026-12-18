'use strict';

const { consume } = require('@civic-link/event-contracts');
const { logger } = require('@civic-link/service-kit');
const {
  handleReportStatusChanged,
  handleReportAssigned,
} = require('../services/report-events.service');

const log = logger('issue-service');

/**
 * Starts the report.status_changed consumer.
 * @param {Object} deps
 * @param {import('pg').Pool} deps.pool
 * @param {Object} deps.connection - amqplib connection
 */
async function createStatusChangedConsumer({ pool, connection }) {
  return consume({
    connection,
    service: 'issue-service',
    routingKey: 'report.status_changed',
    handler: async (envelope) => {
      const outcome = await handleReportStatusChanged({ pool, envelope });
      log.info({ eventId: envelope.eventId, ...outcome }, 'report.status_changed processed');
    },
  });
}

/**
 * Starts the report.assigned consumer.
 * @param {Object} deps
 * @param {import('pg').Pool} deps.pool
 * @param {Object} deps.connection - amqplib connection
 */
async function createAssignedConsumer({ pool, connection }) {
  return consume({
    connection,
    service: 'issue-service',
    routingKey: 'report.assigned',
    handler: async (envelope) => {
      const outcome = await handleReportAssigned({ pool, envelope });
      log.info({ eventId: envelope.eventId, ...outcome }, 'report.assigned processed');
    },
  });
}

module.exports = { createStatusChangedConsumer, createAssignedConsumer };
