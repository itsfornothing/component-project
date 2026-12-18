'use strict';

/**
 * Rejects write requests that carry a body but are not multipart/form-data.
 * Mirrors service-kit's requireJson for endpoints that accept multipart uploads.
 * Requests without a body are left for schema validation / multer.
 */
function requireMultipart() {
  return function requireMultipartMiddleware(req, res, next) {
    const hasBody =
      req.headers['content-length'] > 0 || req.headers['transfer-encoding'] !== undefined;

    if (req.method === 'POST' && hasBody) {
      const contentType = req.headers['content-type'] || '';
      if (!contentType.toLowerCase().startsWith('multipart/form-data')) {
        return res.status(400).json({
          error: {
            code: 'MALFORMED_REQUEST',
            message: 'Content-Type must be multipart/form-data',
          },
        });
      }
    }

    return next();
  };
}

module.exports = { requireMultipart };
