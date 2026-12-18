'use strict';

const categoryRepository = require('../repositories/category.repository');

/**
 * List seeded report categories.
 * @param {import('pg').Pool} pool
 * @returns {Promise<Array<{ id: number, name: string }>>}
 */
async function listCategories(pool) {
  return categoryRepository.listAll(pool);
}

module.exports = { listCategories };
