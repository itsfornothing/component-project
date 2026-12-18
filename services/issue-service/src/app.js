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

/**
 * Creates the Express application.
 * @param {Object} deps
 * @param {import('pg').Pool} deps.pool
 * @param {Object} deps.auth       - Auth middleware from @civic-link/auth-middleware
 * @param {Object} deps.geoClient  - httpClient instance pointed at geo-service
 * @param {Object} deps.config     - Loaded configuration
 * @returns {express.Application}
 */
function createApp(deps) {
  const app = express();
  const log = logger('issue-service');

  app.use(correlationId());
  app.use(express.json());

  app.use((req, _res, next) => {
    req.log = log;
    next();
  });

  // Health check
  app.use(healthRouter());

  // Routes
  const { createReportsRoutes } = require('./routes/reports.routes');
  const { createCategoriesRoutes } = require('./routes/categories.routes');

  app.use('/reports', createReportsRoutes(deps));
  app.use('/categories', createCategoriesRoutes(deps));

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
