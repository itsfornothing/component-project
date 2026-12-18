'use strict';

const express = require('express');
const categoriesController = require('../controllers/categories.controller');

/**
 * Creates the /categories router (public, no auth).
 * @param {Object} deps
 * @param {import('pg').Pool} deps.pool
 * @returns {express.Router}
 */
function createCategoriesRoutes(deps) {
  const router = express.Router();

  router.use((req, _res, next) => {
    req.deps = deps;
    next();
  });

  router.get('/', categoriesController.listCategories);

  return router;
}

module.exports = { createCategoriesRoutes };
