'use strict';

const {
  querySummary,
  queryReports,
  exportReports,
} = require('../services/analytics.query.service');

/**
 * GET /analytics/summary
 * Requires officer or admin role.
 */
async function getSummary(req, res, next) {
  try {
    const summary = await querySummary(req.app.locals.pool, req.query, req.user);
    return res.status(200).json(summary);
  } catch (err) {
    next(err);
  }
}

/**
 * GET /analytics/reports
 * Requires officer or admin role.
 */
async function getReports(req, res, next) {
  try {
    const result = await queryReports(req.app.locals.pool, req.query, req.user);
    return res.status(200).json(result);
  } catch (err) {
    next(err);
  }
}

/**
 * GET /analytics/export?format=pdf|xlsx
 * Requires officer or admin role.
 */
async function exportHandler(req, res, next) {
  try {
    const outcome = await exportReports(req.app.locals.pool, req.query, req.user, res);
    if (outcome && outcome.error) {
      return res.status(outcome.error.status).json({
        error: { code: outcome.error.code, message: outcome.error.message },
      });
    }
    // Response already written by the export helper
  } catch (err) {
    next(err);
  }
}

module.exports = { getSummary, getReports, exportReports: exportHandler };
