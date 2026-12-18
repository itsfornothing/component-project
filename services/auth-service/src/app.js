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
  requireJson,
} = require('@civic-link/service-kit');
const { createAuthRoutes } = require('./routes/auth.routes');
const { createJWKSRoutes } = require('./routes/jwks.routes');
const { createUsersRoutes } = require('./routes/users.routes');

/**
 * Creates the Express application
 * @param {Object} deps - Dependencies
 * @param {import('pg').Pool} deps.pool - Database connection pool
 * @param {Object} deps.auth - Auth middleware
 * @param {Object} deps.config - Configuration
 * @param {Object} deps.keys - JWT keys (privateKey, publicKey, kid)
 * @returns {express.Application}
 */
function createApp(deps) {
  const app = express();
  const log = logger('auth-service');

  // Middleware
  app.use(correlationId());
  app.use(requireJson());
  app.use(express.json());

  // Log all requests
  app.use((req, res, next) => {
    req.log = log;
    log.info({ method: req.method, path: req.path }, 'Request received');
    next();
  });

  // Health check
  app.use(healthRouter());

  // Routes
  app.use('/auth', createAuthRoutes(deps));
  app.use('/.well-known', createJWKSRoutes(deps));
  app.use('/users', createUsersRoutes(deps));

  // Swagger UI
  const openapiPath = path.join(__dirname, '../openapi.yaml');
  if (fs.existsSync(openapiPath)) {
    const openapiYaml = fs.readFileSync(openapiPath, 'utf8');
    const openapiDoc = YAML.parse(openapiYaml);
    app.use('/docs', swaggerUi.serve, swaggerUi.setup(openapiDoc));
  }

  // Error handling
  app.use(notFound());
  app.use(errorHandler());

  return app;
}

module.exports = { createApp };
