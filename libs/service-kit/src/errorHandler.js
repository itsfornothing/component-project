'use strict';

/**
 * Custom HTTP error that services can throw to produce a specific
 * status code and machine-readable error code in the response.
 */
class HttpError extends Error {
  /**
   * @param {number} status  HTTP status code
   * @param {string} code    Machine-readable code, e.g. 'NOT_FOUND'
   * @param {string} message Human-readable description
   */
  constructor(status, code, message) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
  }
}

/**
 * Express error-handling middleware (four-argument signature).
 *
 * Mapping rules:
 *   ZodError                           → 422 VALIDATION_ERROR
 *   SyntaxError with 'JSON'            → 400 MALFORMED_REQUEST
 *   Error with status 400 / type check → 400 MALFORMED_REQUEST
 *   HttpError                          → err.status / err.code
 *   everything else                    → 500 INTERNAL_ERROR (logged)
 */
function errorHandler() {
  // eslint-disable-next-line no-unused-vars
  return function errorHandlerMiddleware(err, req, res, _next) {
    // Zod validation errors
    if (err.name === 'ZodError') {
      return res.status(422).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: err.errors.map((e) => `${e.path.join('.')}: ${e.message}`).join('; '),
        },
      });
    }

    // JSON parse errors (thrown by Express body-parser) or wrong Content-Type
    if (
      err instanceof SyntaxError &&
      (err.message.includes('JSON') || err.type === 'entity.parse.failed')
    ) {
      return res.status(400).json({
        error: { code: 'MALFORMED_REQUEST', message: 'Invalid JSON body' },
      });
    }

    // Known HTTP errors thrown explicitly by service code
    if (err instanceof HttpError) {
      return res.status(err.status).json({
        error: { code: err.code, message: err.message },
      });
    }

    // Body-parser Content-Type mismatch or similar 400s from middleware
    if (err.status === 400 || err.statusCode === 400) {
      return res.status(400).json({
        error: { code: 'MALFORMED_REQUEST', message: err.message || 'Bad request' },
      });
    }

    // Unexpected errors — log and return a generic 500
    const log = req.log || console;
    log.error({ err }, 'Unhandled error');
    return res.status(500).json({
      error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred' },
    });
  };
}

module.exports = { HttpError, errorHandler };
