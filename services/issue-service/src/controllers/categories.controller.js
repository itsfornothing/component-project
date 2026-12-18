'use strict';

const categoriesService = require('../services/categories.service');

/**
 * GET /categories
 */
async function listCategories(req, res, next) {
  try {
    const categories = await categoriesService.listCategories(req.deps.pool);
    res.json(categories);
  } catch (error) {
    next(error);
  }
}

module.exports = { listCategories };
