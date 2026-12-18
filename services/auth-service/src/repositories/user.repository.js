'use strict';

/**
 * User repository for database operations
 */

/**
 * Find user by email
 * @param {import('pg').Pool} pool
 * @param {string} email
 * @returns {Promise<Object|null>}
 */
async function findByEmail(pool, email) {
  const { rows } = await pool.query(
    `SELECT user_id, email, full_name, password_hash, role, department_id, is_active, created_at, updated_at
     FROM users
     WHERE email = $1`,
    [email]
  );
  return rows.length > 0 ? rows[0] : null;
}

/**
 * Find user by ID
 * @param {import('pg').Pool} pool
 * @param {string} userId
 * @returns {Promise<Object|null>}
 */
async function findById(pool, userId) {
  const { rows } = await pool.query(
    `SELECT user_id, email, full_name, role, department_id, is_active, created_at, updated_at
     FROM users
     WHERE user_id = $1`,
    [userId]
  );
  return rows.length > 0 ? rows[0] : null;
}

/**
 * Create a new user
 * @param {import('pg').PoolClient} client - Transaction client
 * @param {Object} userData
 * @returns {Promise<Object>} Created user (without password_hash)
 */
async function create(client, userData) {
  const { email, fullName, passwordHash, role, departmentId } = userData;

  const { rows } = await client.query(
    `INSERT INTO users (email, full_name, password_hash, role, department_id, is_active)
     VALUES ($1, $2, $3, $4, $5, TRUE)
     RETURNING user_id, email, full_name, role, department_id, is_active, created_at, updated_at`,
    [email, fullName, passwordHash, role, departmentId || null]
  );

  return rows[0];
}

/**
 * Serialize user (remove password_hash)
 * @param {Object} user
 * @returns {Object}
 */
function serialize(user) {
  const copy = { ...user };
  delete copy.password_hash;
  return copy;
}

module.exports = {
  findByEmail,
  findById,
  create,
  serialize,
};
