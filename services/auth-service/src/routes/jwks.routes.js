'use strict';

const express = require('express');
const jwksController = require('../controllers/jwks.controller');

function createJWKSRoutes(deps) {
  const router = express.Router();

  // Inject dependencies into request
  router.use((req, res, next) => {
    req.deps = deps;
    next();
  });

  // GET /.well-known/jwks.json
  router.get('/jwks.json', jwksController.getJWKS);

  return router;
}

module.exports = { createJWKSRoutes };
