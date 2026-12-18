'use strict';

const { AsyncLocalStorage } = require('async_hooks');

/**
 * Shared AsyncLocalStorage instance used by both the
 * correlationId middleware and the httpClient to propagate
 * the X-Correlation-ID header without threading it manually
 * through every function call.
 */
const asyncLocalStorage = new AsyncLocalStorage();

module.exports = { asyncLocalStorage };
