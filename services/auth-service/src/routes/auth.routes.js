'use strict';

const express = require('express');
const authController = require('../controllers/auth.controller');

function createAuthRoutes(deps) {
  const router = express.Router();

  // Inject dependencies into request
  router.use((req, res, next) => {
    req.deps = deps;
    next();
  });

  // POST /auth/register
  router.post('/register', authController.register);

  // POST /auth/login
  router.post('/login', authController.login);

  // GET /auth/me (requires authentication)
  router.get('/me', deps.auth.requireAuth(), authController.me);

  return router;
}

module.exports = { createAuthRoutes };
