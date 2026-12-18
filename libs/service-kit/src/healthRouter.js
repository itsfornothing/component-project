'use strict';

const { Router } = require('express');

/**
 * Returns an Express Router that handles GET /health.
 * Response: { status: 'ok' }
 */
function healthRouter() {
  const router = Router();
  router.get('/health', (_req, res) => {
    res.json({ status: 'ok' });
  });
  return router;
}

module.exports = { healthRouter };
