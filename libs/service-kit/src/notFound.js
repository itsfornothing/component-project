'use strict';

/**
 * Express middleware placed after all route handlers.
 * Returns 404 NOT_FOUND for any unmatched request.
 */
function notFound() {
  return function notFoundMiddleware(req, res) {
    res.status(404).json({
      error: { code: 'NOT_FOUND', message: 'The requested resource was not found' },
    });
  };
}

module.exports = { notFound };
