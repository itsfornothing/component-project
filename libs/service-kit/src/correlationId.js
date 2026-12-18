'use strict';

const { v4: uuidv4 } = require('uuid');
const { asyncLocalStorage } = require('./correlationStore');

const HEADER = 'x-correlation-id';

/**
 * Express middleware.
 * Reads X-Correlation-ID from the incoming request; generates a new
 * UUID v4 when the header is absent or empty. Stores the value in:
 *   - AsyncLocalStorage (for outbound httpClient calls)
 *   - res.locals.correlationId (for response header)
 *   - req.correlationId (convenience accessor)
 * Sets X-Correlation-ID on the response.
 */
function correlationId() {
  return function correlationIdMiddleware(req, res, next) {
    const id = req.headers[HEADER] || uuidv4();

    req.correlationId = id;
    res.locals.correlationId = id;
    res.setHeader('X-Correlation-ID', id);

    asyncLocalStorage.run({ correlationId: id }, () => {
      next();
    });
  };
}

module.exports = { correlationId };
