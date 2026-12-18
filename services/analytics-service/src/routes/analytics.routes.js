'use strict';

const { Router } = require('express');
const { getSummary, getReports, exportReports } = require('../controllers/analytics.controller');

/**
 * Creates analytics routes.
 * Full implementations are in task 17 (API endpoints).
 *
 * @param {Object} deps
 * @param {Object} deps.auth  - Auth middleware from @civic-link/auth-middleware
 * @param {import('pg').Pool} deps.pool
 */
function createAnalyticsRoutes({ auth }) {
  const router = Router();
  const { requireAuth } = auth;

  router.get('/summary', requireAuth(['officer', 'admin']), getSummary);
  router.get('/reports', requireAuth(['officer', 'admin']), getReports);
  router.get('/export', requireAuth(['officer', 'admin']), exportReports);

  return router;
}

module.exports = { createAnalyticsRoutes };
