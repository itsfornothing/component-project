'use strict';

const { z } = require('zod');
const { HttpError } = require('@civic-link/service-kit');
const departmentRepo = require('../repositories/department.repository');

const departmentIdSchema = z.string().uuid();

/**
 * Validate a department ID path parameter and throw a 404 when malformed so
 * Postgres never receives an invalid UUID (which would surface as a 500).
 * @param {string} id
 */
function parseDepartmentId(id) {
  if (!departmentIdSchema.safeParse(id).success) {
    throw new HttpError(404, 'NOT_FOUND', 'Department not found');
  }
  return id;
}

const createDepartmentSchema = z.object({
  name: z.string().min(1, 'Name is required'),
  description: z.string().nullish(),
});

const updateDepartmentSchema = z.object({
  name: z.string().min(1).optional(),
  description: z.string().nullish(),
});

/**
 * List all departments.
 * @param {import('pg').Pool} pool
 * @returns {Promise<Object[]>}
 */
async function listDepartments(pool) {
  return departmentRepo.findAll(pool);
}

/**
 * Create a new department.
 * @param {import('pg').Pool} pool
 * @param {Object} body
 * @returns {Promise<Object>}
 */
async function createDepartment(pool, body) {
  const data = createDepartmentSchema.parse(body);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const dept = await departmentRepo.create(client, data);
    await client.query('COMMIT');
    return dept;
  } catch (error) {
    await client.query('ROLLBACK');
    // Unique constraint violation
    if (error.code === '23505') {
      throw new HttpError(409, 'DEPARTMENT_CONFLICT', 'A department with that name already exists');
    }
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Update a department.
 * @param {import('pg').Pool} pool
 * @param {string} id
 * @param {Object} body
 * @returns {Promise<Object>}
 */
async function updateDepartment(pool, id, body) {
  const data = updateDepartmentSchema.parse(body);
  id = parseDepartmentId(id);

  if (Object.keys(data).length === 0) {
    throw new HttpError(422, 'VALIDATION_ERROR', 'At least one field must be provided');
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const existing = await departmentRepo.findById(client, id);
    if (!existing) {
      throw new HttpError(404, 'NOT_FOUND', 'Department not found');
    }

    const updated = await departmentRepo.update(client, id, data);
    await client.query('COMMIT');
    return updated;
  } catch (error) {
    await client.query('ROLLBACK');
    if (error.code === '23505') {
      throw new HttpError(409, 'DEPARTMENT_CONFLICT', 'A department with that name already exists');
    }
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Delete a department (409 if it has active references).
 * @param {import('pg').Pool} pool
 * @param {string} id
 * @returns {Promise<void>}
 */
async function deleteDepartment(pool, id) {
  id = parseDepartmentId(id);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const existing = await departmentRepo.findById(client, id);
    if (!existing) {
      throw new HttpError(404, 'NOT_FOUND', 'Department not found');
    }

    const result = await departmentRepo.remove(client, id);
    if (!result.deleted) {
      throw new HttpError(409, 'DEPARTMENT_IN_USE', result.reason);
    }

    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

module.exports = {
  listDepartments,
  createDepartment,
  updateDepartment,
  deleteDepartment,
};
