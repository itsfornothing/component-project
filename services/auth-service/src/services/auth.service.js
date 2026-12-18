'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const { z } = require('zod');
const { enqueue } = require('@civic-link/event-contracts');
const { HttpError } = require('@civic-link/service-kit');
const userRepository = require('../repositories/user.repository');
const { signToken } = require('./token.service');

const registerSchema = z.object({
  fullName: z.string().min(1, 'Full name is required'),
  email: z.string().email('Invalid email format'),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(72, 'Password must be at most 72 characters'),
  // Any `role` field is silently stripped: registration always creates a citizen.
});

const loginSchema = z.object({
  email: z.string().email('Invalid email format'),
  password: z.string().min(1, 'Password is required'),
});

// Dummy bcrypt hash (cost 10) used to keep login timing uniform for unknown emails
const DUMMY_HASH = '$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy';

/**
 * Generates RSA key pair and writes PEM files
 * @param {string} privateKeyPath
 * @param {string} publicKeyPath
 * @returns {{ kid: string }} Key ID derived from public key
 */
function generateKeyPair(privateKeyPath, publicKeyPath) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });

  const dir = path.dirname(privateKeyPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  fs.writeFileSync(privateKeyPath, privateKey, { mode: 0o600 });
  fs.writeFileSync(publicKeyPath, publicKey, { mode: 0o644 });

  const kid = deriveKid(publicKey);
  return { kid };
}

/**
 * Derives a key ID from the SHA-256 thumbprint of the public key DER
 * @param {string} publicKeyPem
 * @returns {string}
 */
function deriveKid(publicKeyPem) {
  const publicKeyDer = crypto.createPublicKey(publicKeyPem).export({ type: 'spki', format: 'der' });
  return crypto.createHash('sha256').update(publicKeyDer).digest('hex');
}

/**
 * Ensures RSA key pair exists; generates if not present (idempotent)
 * @param {string} privateKeyPath
 * @param {string} publicKeyPath
 * @returns {{ kid: string }}
 */
function ensureKeyPair(privateKeyPath, publicKeyPath) {
  if (fs.existsSync(privateKeyPath) && fs.existsSync(publicKeyPath)) {
    const publicKeyPem = fs.readFileSync(publicKeyPath, 'utf8');
    return { kid: deriveKid(publicKeyPem) };
  }
  return generateKeyPair(privateKeyPath, publicKeyPath);
}

/**
 * Seeds admin user if no admin exists (idempotent)
 * @param {import('pg').Pool} pool
 * @param {string} email
 * @param {string} password
 */
async function seedAdmin(pool, email, password) {
  const client = await pool.connect();
  try {
    const { rows } = await client.query(`SELECT user_id FROM users WHERE role = 'admin' LIMIT 1`);
    if (rows.length > 0) return;

    const passwordHash = await bcrypt.hash(password, 10);
    await client.query(
      `INSERT INTO users (email, full_name, password_hash, role, is_active)
       VALUES ($1, $2, $3, 'admin', TRUE)`,
      [email, 'System Administrator', passwordHash]
    );
    // eslint-disable-next-line no-console
    console.log(`Admin user seeded: ${email}`);
  } finally {
    client.release();
  }
}

/**
 * Register a new citizen account. Any `role` field is ignored.
 * User insert and `user.registered` outbox insert share one transaction.
 *
 * @param {import('pg').Pool} pool
 * @param {Object} body
 * @returns {Promise<Object>} Serialized user (no password_hash)
 */
async function registerUser(pool, body) {
  const data = registerSchema.parse(body);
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
      role: 'citizen',
      departmentId: null,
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
 * Authenticate a user and issue an RS256 JWT.
 *
 * Unknown emails still perform a bcrypt comparison against a dummy hash so
 * that response timing does not reveal whether the account exists.
 *
 * @param {import('pg').Pool} pool
 * @param {{ privateKey: string, kid: string }} keys
 * @param {Object} body
 * @returns {Promise<{ token: string, user: Object }>}
 */
async function authenticateUser(pool, keys, body) {
  const data = loginSchema.parse(body);
  const user = await userRepository.findByEmail(pool, data.email);

  const hashToCompare = user ? user.password_hash : DUMMY_HASH;
  const isValid = await bcrypt.compare(data.password, hashToCompare);

  if (!user || !isValid) {
    throw new HttpError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
  }

  if (!user.is_active) {
    throw new HttpError(403, 'ACCOUNT_INACTIVE', 'Account has been deactivated');
  }

  const token = signToken(
    {
      sub: user.user_id,
      role: user.role,
      departmentId: user.department_id,
    },
    keys.privateKey,
    keys.kid
  );

  return { token, user: userRepository.serialize(user) };
}

/**
 * Return the current user's profile (without password_hash)
 * @param {import('pg').Pool} pool
 * @param {string} userId
 * @returns {Promise<Object>}
 */
async function getUserProfile(pool, userId) {
  const user = await userRepository.findById(pool, userId);
  if (!user) {
    throw new HttpError(404, 'USER_NOT_FOUND', 'User not found');
  }
  return userRepository.serialize(user);
}

module.exports = {
  DUMMY_HASH,
  registerSchema,
  loginSchema,
  generateKeyPair,
  deriveKid,
  ensureKeyPair,
  seedAdmin,
  registerUser,
  authenticateUser,
  getUserProfile,
};
