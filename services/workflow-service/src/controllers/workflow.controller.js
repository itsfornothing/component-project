'use strict';

const workflowService = require('../services/workflow.service');

/**
 * POST /workflow/reports/:id/assign
 */
async function assignReport(req, res, next) {
  try {
    const assignment = await workflowService.assignReport({
      pool: req.deps.pool,
      reportId: req.params.id,
      body: req.body,
      user: req.user,
      authHeader: req.headers.authorization,
      issueHttpClient: req.deps.issueHttpClient,
    });
    res.status(201).json(assignment);
  } catch (error) {
    next(error);
  }
}

/**
 * POST /workflow/reports/:id/status
 */
async function changeStatus(req, res, next) {
  try {
    const historyRow = await workflowService.changeStatus({
      pool: req.deps.pool,
      reportId: req.params.id,
      body: req.body,
      user: req.user,
    });
    res.json(historyRow);
  } catch (error) {
    next(error);
  }
}

/**
 * GET /workflow/reports/:id/history
 */
async function getHistory(req, res, next) {
  try {
    const history = await workflowService.getHistory({
      pool: req.deps.pool,
      reportId: req.params.id,
      user: req.user,
    });
    res.json({ history });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /workflow/queue
 */
async function getQueue(req, res, next) {
  try {
    const result = await workflowService.getQueue({
      pool: req.deps.pool,
      user: req.user,
      query: req.query,
    });
    res.json(result);
  } catch (error) {
    next(error);
  }
}

module.exports = { assignReport, changeStatus, getHistory, getQueue };
