'use strict';

const express = require('express');
const path = require('path');
const fs = require('fs');
const swaggerUi = require('swagger-ui-express');
const YAML = require('yaml');
const {
  logger,
  correlationId,
  errorHandler,
  notFound,
  healthRouter,
} = require('@civic-link/service-kit');
const { createAnalyticsRoutes } = require('./routes/analytics.routes');

/**
 * Creates the Express application.
 * @param {Object} deps
 * @param {import('pg').Pool} deps.pool
 * @param {Object} deps.auth  - Auth middleware from @civic-link/auth-middleware
 * @returns {express.Application}
 */
function createApp(deps) {
  const app = express();
  const log = logger('analytics-service');

  // Attach pool to app.locals so controllers can access it via req.app.locals.pool
  app.locals.pool = deps.pool;

  app.use(correlationId());
  app.use(express.json());

  app.use((req, _res, next) => {
    req.log = log;
    next();
  });

  // Health check
  app.use(healthRouter());

  // Analytics routes
  app.use('/analytics', createAnalyticsRoutes(deps));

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
