'use strict';

const express = require('express');
const workflowController = require('../controllers/workflow.controller');

function createWorkflowRoutes(deps) {
  const router = express.Router();

  // Inject dependencies
  router.use((req, _res, next) => {
    req.deps = deps;
    next();
  });

  // POST /workflow/reports/:id/assign — admin only
  router.post(
    '/reports/:id/assign',
    deps.auth.requireAuth(['admin']),
    workflowController.assignReport
  );

  // POST /workflow/reports/:id/status — officer or admin
  router.post(
    '/reports/:id/status',
    deps.auth.requireAuth(['officer', 'admin']),
    workflowController.changeStatus
  );

  // GET /workflow/reports/:id/history — owner (citizen), officer, or admin
  router.get(
    '/reports/:id/history',
    deps.auth.requireAuth([]),
    workflowController.getHistory
  );

  // GET /workflow/queue — officer only
  router.get(
    '/queue',
    deps.auth.requireAuth(['officer']),
    workflowController.getQueue
  );

  return router;
}

module.exports = { createWorkflowRoutes };
