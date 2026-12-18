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
const { createGeoRoutes } = require('./routes/geo.routes');

/**
 * Creates the Express application for geo-service.
 *
 * @param {Object} deps
 * @param {import('pg').Pool} deps.pool       - Database connection pool
 * @param {Object} deps.bbox                  - Parsed SERVICE_AREA_BBOX
 * @param {Object} [deps.auth]                - Auth middleware (for future protected endpoints)
 * @param {Object} deps.config                - Loaded configuration
 * @returns {express.Application}
 */
function createApp(deps) {
  const app = express();
  const log = logger('geo-service');

  app.use(correlationId());
  app.use(express.json());

  app.use((req, _res, next) => {
    req.log = log;
    next();
  });

  // Health check
  app.use(healthRouter());

  // Routes
  app.use('/geo', createGeoRoutes(deps));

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
