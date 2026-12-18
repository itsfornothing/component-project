'use strict';

const pino = require('pino');
const { asyncLocalStorage } = require('./correlationStore');

/**
 * Creates a pino logger for a named service.
 * Every log line includes `service` and, if present in the
 * AsyncLocalStorage context, `correlationId`.
 *
 * @param {string} serviceName
 * @returns {import('pino').Logger}
 */
function logger(serviceName) {
  return pino({
    base: { service: serviceName },
    mixin() {
      const store = asyncLocalStorage.getStore();
      return store ? { correlationId: store.correlationId } : {};
    },
    timestamp: pino.stdTimeFunctions.isoTime,
  });
}

module.exports = { logger };
