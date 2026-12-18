'use strict';

const axios = require('axios');
const { asyncLocalStorage } = require('./correlationStore');

/**
 * Creates a pre-configured Axios instance for service-to-service calls.
 *
 * Request interceptor automatically adds:
 *   - X-Correlation-ID from the current AsyncLocalStorage context
 *   - Authorization header when present in the ALS context
 *     (callers store the forwarded token via setAuthorization())
 *
 * @param {{ baseURL: string, timeoutMs?: number }} options
 * @returns {import('axios').AxiosInstance}
 */
function httpClient({ baseURL, timeoutMs = 5000 }) {
  const instance = axios.create({ baseURL, timeout: timeoutMs });

  instance.interceptors.request.use((config) => {
    const store = asyncLocalStorage.getStore();
    if (store) {
      if (store.correlationId) {
        config.headers['X-Correlation-ID'] = store.correlationId;
      }
      if (store.authorization) {
        config.headers['Authorization'] = store.authorization;
      }
    }
    return config;
  });

  return instance;
}

/**
 * Stores an Authorization header value in the current ALS context so that
 * all httpClient instances created in the same request chain will forward it.
 * Call this in route handlers that need to propagate the caller's token.
 *
 * @param {string} authorization  Full value, e.g. 'Bearer eyJ…'
 */
function setAuthorization(authorization) {
  const store = asyncLocalStorage.getStore();
  if (store) {
    store.authorization = authorization;
  }
}

module.exports = { httpClient, setAuthorization };
