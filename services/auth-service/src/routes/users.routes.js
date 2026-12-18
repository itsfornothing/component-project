'use strict';

const express = require('express');
const usersController = require('../controllers/users.controller');

function createUsersRoutes(deps) {
  const router = express.Router();

  // Inject dependencies into request
  router.use((req, res, next) => {
    req.deps = deps;
    next();
  });

  // All user management routes require admin role
  router.use(deps.auth.requireAuth(['admin']));

  // GET /users - List users with filters and pagination
  router.get('/', usersController.listUsers);

  // POST /users - Create officer or admin account
  router.post('/', usersController.createUser);

  // PATCH /users/:id - Update user role, department, or active status
  router.patch('/:id', usersController.updateUser);

  return router;
}

module.exports = { createUsersRoutes };
