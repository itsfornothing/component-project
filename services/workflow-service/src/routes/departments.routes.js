'use strict';

const express = require('express');
const departmentsController = require('../controllers/departments.controller');

function createDepartmentsRoutes(deps) {
  const router = express.Router();

  // Inject dependencies
  router.use((req, _res, next) => {
    req.deps = deps;
    next();
  });

  // GET /departments — any authenticated role
  router.get('/', deps.auth.requireAuth([]), departmentsController.listDepartments);

  // POST /departments — admin only
  router.post('/', deps.auth.requireAuth(['admin']), departmentsController.createDepartment);

  // PATCH /departments/:id — admin only
  router.patch('/:id', deps.auth.requireAuth(['admin']), departmentsController.updateDepartment);

  // DELETE /departments/:id — admin only
  router.delete('/:id', deps.auth.requireAuth(['admin']), departmentsController.deleteDepartment);

  return router;
}

module.exports = { createDepartmentsRoutes };
