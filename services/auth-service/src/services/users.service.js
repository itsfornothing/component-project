'use strict';

const bcrypt = require('bcryptjs');
const { z } = require('zod');
const { enqueue } = require('@civic-link/event-contracts');
const { HttpError } = require('@civic-link/service-kit');
const userRepository = require('../repositories/user.repository');

const createUserSchema = z.object({
  fullName: z.string().min(1, 'Full name is required'),
  email: z.string().email('Invalid email format'),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(72, 'Password must be at most 72 characters'),
  role: z.enum(['officer', 'admin'], {
    errorMap: () => ({ message: "Role must be 'officer' or 'admin'" }),
  }),
  departmentId: z.string().uuid().optional().nullable(),
});

const updateUserSchema = z.object({
  role: z.enum(['citizen', 'officer', 'admin']).optional(),
  departmentId: z.string().uuid().optional().nullable(),
  isActive: z.boolean().optional(),
});

const listQuerySchema = z.object({
  role: z.enum(['citizen', 'officer', 'admin']).optional(),
  departmentId: z.string().uuid('departmentId must be a UUID').optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

const uuidSchema = z.string().uuid();

/**
 * List users with optional role/department filters and pagination.
 * @param {import('pg').Pool} pool
 * @param {Object} query
 * @returns {Promise<{ users: Object[], pagination: Object }>}
 */
async function listUsers(pool, query) {
  const { role, departmentId, page, limit } = listQuerySchema.parse(query);
  const offset = (page - 1) * limit;

  const conditions = [];
  const params = [];
  let paramCount = 0;

  if (role) {
    paramCount++;
    conditions.push(`role = $${paramCount}`);
    params.push(role);
  }
  if (departmentId) {
    paramCount++;
    conditions.push(`department_id = $${paramCount}`);
    params.push(departmentId);
  }
  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const { rows } = await pool.query(
    `SELECT user_id, email, full_name, role, department_id, is_active, created_at, updated_at
     FROM users
     ${whereClause}
     ORDER BY created_at DESC
     LIMIT $${paramCount + 1} OFFSET $${paramCount + 2}`,
    [...params, limit, offset]
  );

  const { rows: countRows } = await pool.query(`SELECT COUNT(*) FROM users ${whereClause}`, params);
  const total = parseInt(countRows[0].count, 10);

  return {
    users: rows.map(userRepository.serialize),
    pagination: {
      page,
      limit,
      total,
      pages: Math.ceil(total / limit),
    },
  };
}

/**
 * Create an officer or admin account and enqueue `user.registered`.
 * @param {import('pg').Pool} pool
 * @param {Object} body
 * @returns {Promise<Object>} Serialized user
 */
async function createUser(pool, body) {
  const data = createUserSchema.parse(body);
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const existing = await userRepository.findByEmail(client, data.email);
    if (existing) {
      throw new HttpError(409, 'EMAIL_CONFLICT', 'Email already registered');
    }

    const passwordHash = await bcrypt.hash(data.password, 10);
    const user = await userRepository.create(client, {
      email: data.email,
      fullName: data.fullName,
      passwordHash,
      role: data.role,
      departmentId: data.departmentId || null,
    });

    await enqueue(client, 'user.registered', {
      userId: user.user_id,
      email: user.email,
      fullName: user.full_name,
      role: user.role,
      departmentId: user.department_id,
    });

    await client.query('COMMIT');
    return userRepository.serialize(user);
  } catch (error) {
    await client.query('ROLLBACK');
    if (error.code === '23505') {
      throw new HttpError(409, 'EMAIL_CONFLICT', 'Email already registered');
    }
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Update a user's role, departmentId, or isActive flag.
 * Enqueues `user.updated` only when at least one of those fields changed.
 *
 * @param {import('pg').Pool} pool
 * @param {string} id
 * @param {Object} body
 * @returns {Promise<Object>} Serialized updated user
 */
async function updateUser(pool, id, body) {
  if (!uuidSchema.safeParse(id).success) {
    throw new HttpError(404, 'USER_NOT_FOUND', 'User not found');
  }

  const data = updateUserSchema.parse(body);
  if (data.role === undefined && data.departmentId === undefined && data.isActive === undefined) {
    throw new HttpError(422, 'VALIDATION_ERROR', 'At least one field must be provided');
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const user = await userRepository.findById(client, id);
    if (!user) {
      throw new HttpError(404, 'USER_NOT_FOUND', 'User not found');
    }

    const changed = {
      role: data.role !== undefined && data.role !== user.role,
      departmentId: data.departmentId !== undefined && data.departmentId !== user.department_id,
      isActive: data.isActive !== undefined && data.isActive !== user.is_active,
    };
    const hasChanges = changed.role || changed.departmentId || changed.isActive;

    const updates = [];
    const params = [];
    let paramCount = 0;

    if (data.role !== undefined) {
      paramCount++;
      updates.push(`role = $${paramCount}`);
      params.push(data.role);
    }
    if (data.departmentId !== undefined) {
      paramCount++;
      updates.push(`department_id = $${paramCount}`);
      params.push(data.departmentId);
    }
    if (data.isActive !== undefined) {
      paramCount++;
      updates.push(`is_active = $${paramCount}`);
      params.push(data.isActive);
    }

    updates.push('updated_at = NOW()');
    params.push(id);
    const idParam = paramCount + 1;

    const { rows } = await client.query(
      `UPDATE users
       SET ${updates.join(', ')}
       WHERE user_id = $${idParam}
       RETURNING user_id, email, full_name, role, department_id, is_active, created_at, updated_at`,
      params
    );
    const updatedUser = rows[0];

    if (hasChanges) {
      await enqueue(client, 'user.updated', {
        userId: updatedUser.user_id,
        email: updatedUser.email,
        fullName: updatedUser.full_name,
        role: updatedUser.role,
        departmentId: updatedUser.department_id,
        isActive: updatedUser.is_active,
      });
    }

    await client.query('COMMIT');
    return userRepository.serialize(updatedUser);
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

module.exports = {
  createUserSchema,
  updateUserSchema,
  listQuerySchema,
  listUsers,
  createUser,
  updateUser,
};
