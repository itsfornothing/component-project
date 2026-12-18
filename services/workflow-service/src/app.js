'use strict';

const express = require('express');
const path = require('path');
const swaggerUi = require('swagger-ui-express');
const YAML = require('yaml');
const fs = require('fs');
const {
  logger,
  correlationId,
  errorHandler,
  notFound,
  healthRouter,
} = require('@civic-link/service-kit');
const { createDepartmentsRoutes } = require('./routes/departments.routes');
const { createWorkflowRoutes } = require('./routes/workflow.routes');
const { httpClient } = require('@civic-link/service-kit');

/**
 * Creates the Express application.
 * @param {Object} deps
 * @param {import('pg').Pool} deps.pool
 * @param {Object} deps.auth            - Auth middleware from @civic-link/auth-middleware
 * @param {Object} deps.config          - Loaded configuration
 * @param {Object} [deps.issueHttpClient] - Optional override for issue-service HTTP client (for tests)
 * @returns {express.Application}
 */
function createApp(deps) {
  // Default issueHttpClient using config (if not overridden by tests)
  if (!deps.issueHttpClient) {
    const issueServiceUrl =
      (deps.config && deps.config.issueServiceUrl) ||
      process.env.ISSUE_SERVICE_URL ||
      'http://issue-service:3002';
    deps.issueHttpClient = httpClient({ baseURL: issueServiceUrl, timeoutMs: 5000 });
  }
  const app = express();
  const log = logger('workflow-service');

  app.use(correlationId());
  app.use(express.json());

  app.use((req, _res, next) => {
    req.log = log;
    next();
  });

  // Health check
  app.use(healthRouter());

  // Routes
  app.use('/departments', createDepartmentsRoutes(deps));
  app.use('/workflow', createWorkflowRoutes(deps));

  // Swagger UI
  const openapiPath = path.join(__dirname, '../openapi.yaml');
  if (fs.existsSync(openapiPath)) {
    const openapiYaml = fs.readFileSync(openapiPath, 'utf8');
    const openapiDoc = YAML.parse(openapiYaml);
    app.use('/docs', swaggerUi.serve, swaggerUi.setup(openapiDoc));
  }

  app.use(notFound());
  app.use(errorHandler());

  return app;
}

module.exports = { createApp };
