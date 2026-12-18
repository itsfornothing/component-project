'use strict';

/**
 * Express middleware that rejects write requests whose body is present but
 * not declared as JSON with 400 MALFORMED_REQUEST.
 *
 * Requirements (Req 1.7): a request body with the wrong Content-Type must be
 * treated as a malformed request (400), not as a validation failure (422).
 * Requests without a body are left to schema validation (missing fields → 422).
 *
 * @returns {Function} Express middleware
 */
function requireJson() {
  return function requireJsonMiddleware(req, res, next) {
    const hasBody =
      req.headers['content-length'] > 0 || req.headers['transfer-encoding'] !== undefined;

    if (['POST', 'PUT', 'PATCH'].includes(req.method) && hasBody) {
      const contentType = req.headers['content-type'] || '';
      if (!contentType.toLowerCase().startsWith('application/json')) {
        return res.status(400).json({
          error: {
            code: 'MALFORMED_REQUEST',
            message: 'Content-Type must be application/json',
          },
        });
      }
    }

    next();
  };
}

module.exports = { requireJson };
