'use strict';

/**
 * Category repository. Categories are seeded by migration 001_categories.sql.
 */

/**
 * List all categories in seed order.
 * @param {import('pg').Pool} pool
 * @returns {Promise<Array<{ id: number, name: string }>>}
 */
async function listAll(pool) {
  const { rows } = await pool.query('SELECT id, name FROM categories ORDER BY id');
  return rows;
}

/**
 * Find a category by exact name.
 * @param {import('pg').Pool | import('pg').PoolClient} db
 * @param {string} name
 * @returns {Promise<{ id: number, name: string } | null>}
 */
async function findByName(db, name) {
  const { rows } = await db.query('SELECT id, name FROM categories WHERE name = $1', [name]);
  return rows[0] || null;
}

module.exports = { listAll, findByName };
