'use strict';

const request = require('supertest');
const path = require('path');
const jestOpenAPI = require('jest-openapi').default;
const { startPostgres } = require('@civic-link/service-kit/test-utils');
const { createAuth } = require('@civic-link/auth-middleware');
const { makeTestKeys } = require('@civic-link/auth-middleware/test-utils');
const { runMigrations } = require('@civic-link/service-kit');
const { createApp } = require('../src/app');
const bcrypt = require('bcryptjs');

// Load OpenAPI spec for contract testing
const openapiPath = path.join(__dirname, '../openapi.yaml');
jestOpenAPI(openapiPath);

describe('User Management API', () => {
  let pg;
  let app;
  let testKeys;
  let adminToken;
  let officerToken;
  let citizenToken;
  let adminUserId;
  let testOfficerId;

  beforeAll(async () => {
    // Start test database
    pg = await startPostgres({ postgis: false });

    // Run migrations
    const migrationsDir = path.join(__dirname, '../src/migrations');
    await runMigrations(pg.pool, migrationsDir);

    // Setup test keys
    testKeys = makeTestKeys();

    // Create test users
    const adminHash = await bcrypt.hash('Admin1234!', 10);
    const officerHash = await bcrypt.hash('Officer1234!', 10);
    const citizenHash = await bcrypt.hash('Citizen1234!', 10);

    const { rows: adminRows } = await pg.pool.query(
      `INSERT INTO users (email, full_name, password_hash, role, is_active)
       VALUES ($1, $2, $3, $4, TRUE)
       RETURNING user_id`,
      ['admin@test.com', 'Admin User', adminHash, 'admin']
    );
    adminUserId = adminRows[0].user_id;

    const { rows: officerRows } = await pg.pool.query(
      `INSERT INTO users (email, full_name, password_hash, role, is_active)
       VALUES ($1, $2, $3, $4, TRUE)
       RETURNING user_id`,
      ['officer@test.com', 'Officer User', officerHash, 'officer']
    );
    testOfficerId = officerRows[0].user_id;

    await pg.pool.query(
      `INSERT INTO users (email, full_name, password_hash, role, is_active)
       VALUES ($1, $2, $3, $4, TRUE)`,
      ['citizen@test.com', 'Citizen User', citizenHash, 'citizen']
    );

    // Generate tokens
    adminToken = testKeys.signToken({
      sub: adminUserId,
      role: 'admin',
      departmentId: null,
    });

    officerToken = testKeys.signToken({
      sub: testOfficerId,
      role: 'officer',
      departmentId: null,
    });

    citizenToken = testKeys.signToken({
      sub: 'some-citizen-id',
      role: 'citizen',
      departmentId: null,
    });

    // Create app
    const auth = createAuth({ getKey: testKeys.getKey });

    app = createApp({
      pool: pg.pool,
      auth,
      keys: {
        privateKey: 'test-private-key',
        publicKey: 'test-public-key',
        kid: 'test-kid',
      },
    });
  }, 60000);

  afterAll(async () => {
    if (pg) {
      await pg.stop();
    }
  });

  describe('GET /users', () => {
    it('should return user list for admin', async () => {
      const response = await request(app)
        .get('/users')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      expect(response.body).toHaveProperty('users');
      expect(response.body).toHaveProperty('pagination');
      expect(Array.isArray(response.body.users)).toBe(true);
      expect(response.body.users.length).toBeGreaterThan(0);

      // Verify no password_hash in response
      response.body.users.forEach((user) => {
        expect(user).not.toHaveProperty('password_hash');
      });

      // OpenAPI contract test
      expect(response).toSatisfyApiSpec();
    });

    it('should filter users by role', async () => {
      const response = await request(app)
        .get('/users?role=admin')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      expect(response.body.users).toHaveLength(1);
      expect(response.body.users[0].role).toBe('admin');
      expect(response).toSatisfyApiSpec();
    });

    it('should filter users by departmentId', async () => {
      const deptId = '123e4567-e89b-12d3-a456-426614174000';

      // Create a user with department
      await pg.pool.query(
        `INSERT INTO users (email, full_name, password_hash, role, department_id, is_active)
         VALUES ($1, $2, $3, $4, $5, TRUE)`,
        [
          'dept-officer@test.com',
          'Dept Officer',
          await bcrypt.hash('Pass1234!', 10),
          'officer',
          deptId,
        ]
      );

      const response = await request(app)
        .get(`/users?departmentId=${deptId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      expect(response.body.users.length).toBeGreaterThan(0);
      response.body.users.forEach((user) => {
        expect(user.department_id).toBe(deptId);
      });
      expect(response).toSatisfyApiSpec();
    });

    it('should paginate results', async () => {
      const response = await request(app)
        .get('/users?page=1&limit=2')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      expect(response.body.users.length).toBeLessThanOrEqual(2);
      expect(response.body.pagination.page).toBe(1);
      expect(response.body.pagination.limit).toBe(2);
      expect(response).toSatisfyApiSpec();
    });

    it('should return 403 for non-admin users', async () => {
      const response = await request(app)
        .get('/users')
        .set('Authorization', `Bearer ${officerToken}`)
        .expect(403);

      expect(response).toSatisfyApiSpec();
    });

    it('should return 403 for citizen users', async () => {
      const response = await request(app)
        .get('/users')
        .set('Authorization', `Bearer ${citizenToken}`)
        .expect(403);

      expect(response).toSatisfyApiSpec();
    });

    it('should return 401 without token', async () => {
      await request(app).get('/users').expect(401);
    });
  });

  describe('POST /users', () => {
    it('should create officer account for admin', async () => {
      const response = await request(app)
        .post('/users')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          fullName: 'New Officer',
          email: 'new-officer@test.com',
          password: 'Officer1234!',
          role: 'officer',
          departmentId: '123e4567-e89b-12d3-a456-426614174000',
        })
        .expect(201);

      expect(response.body).toHaveProperty('user_id');
      expect(response.body.email).toBe('new-officer@test.com');
      expect(response.body.role).toBe('officer');
      expect(response.body.department_id).toBe('123e4567-e89b-12d3-a456-426614174000');
      expect(response.body).not.toHaveProperty('password_hash');

      // Verify outbox event was created
      const { rows } = await pg.pool.query(
        `SELECT * FROM outbox WHERE routing_key = 'user.registered' ORDER BY created_at DESC LIMIT 1`
      );
      expect(rows.length).toBe(1);
      expect(rows[0].payload.data.userId).toBe(response.body.user_id);

      expect(response).toSatisfyApiSpec();
    });

    it('should create admin account for admin', async () => {
      const response = await request(app)
        .post('/users')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          fullName: 'New Admin',
          email: 'new-admin@test.com',
          password: 'Admin1234!',
          role: 'admin',
        })
        .expect(201);

      expect(response.body.role).toBe('admin');
      expect(response.body.department_id).toBeNull();
      expect(response).toSatisfyApiSpec();
    });

    it('should return 409 for duplicate email', async () => {
      const response = await request(app)
        .post('/users')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          fullName: 'Duplicate',
          email: 'admin@test.com',
          password: 'Password1234!',
          role: 'officer',
        })
        .expect(409);

      expect(response.body.error.code).toBe('EMAIL_CONFLICT');
      expect(response).toSatisfyApiSpec();
    });

    it('should return 422 for invalid role', async () => {
      const response = await request(app)
        .post('/users')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          fullName: 'Invalid Role',
          email: 'invalid@test.com',
          password: 'Password1234!',
          role: 'citizen', // Not allowed in admin creation
        })
        .expect(422);

      expect(response).toSatisfyApiSpec();
    });

    it('should return 422 for password too short', async () => {
      const response = await request(app)
        .post('/users')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          fullName: 'Short Pass',
          email: 'short@test.com',
          password: 'short',
          role: 'officer',
        })
        .expect(422);

      expect(response).toSatisfyApiSpec();
    });

    it('should return 422 for password too long', async () => {
      const response = await request(app)
        .post('/users')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          fullName: 'Long Pass',
          email: 'long@test.com',
          password: 'a'.repeat(73),
          role: 'officer',
        })
        .expect(422);

      expect(response).toSatisfyApiSpec();
    });

    it('should return 403 for non-admin users', async () => {
      const response = await request(app)
        .post('/users')
        .set('Authorization', `Bearer ${officerToken}`)
        .send({
          fullName: 'Forbidden',
          email: 'forbidden@test.com',
          password: 'Password1234!',
          role: 'officer',
        })
        .expect(403);

      expect(response).toSatisfyApiSpec();
    });
  });

  describe('PATCH /users/:id', () => {
    it('should update user role', async () => {
      // Create a test user to update
      const { rows } = await pg.pool.query(
        `INSERT INTO users (email, full_name, password_hash, role, is_active)
         VALUES ($1, $2, $3, $4, TRUE)
         RETURNING user_id`,
        ['update-test@test.com', 'Update Test', await bcrypt.hash('Pass1234!', 10), 'citizen']
      );
      const userId = rows[0].user_id;

      const response = await request(app)
        .patch(`/users/${userId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ role: 'officer' })
        .expect(200);

      expect(response.body.role).toBe('officer');
      expect(response).toSatisfyApiSpec();

      // Verify outbox event was created
      const { rows: outboxRows } = await pg.pool.query(
        `SELECT * FROM outbox WHERE routing_key = 'user.updated' ORDER BY created_at DESC LIMIT 1`
      );
      expect(outboxRows.length).toBe(1);
      expect(outboxRows[0].payload.data.userId).toBe(userId);
    });

    it('should update user department', async () => {
      const deptId = '223e4567-e89b-12d3-a456-426614174000';

      const response = await request(app)
        .patch(`/users/${testOfficerId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ departmentId: deptId })
        .expect(200);

      expect(response.body.department_id).toBe(deptId);
      expect(response).toSatisfyApiSpec();
    });

    it('should update user active status', async () => {
      // Create a test user
      const { rows } = await pg.pool.query(
        `INSERT INTO users (email, full_name, password_hash, role, is_active)
         VALUES ($1, $2, $3, $4, TRUE)
         RETURNING user_id`,
        [
          'deactivate-test@test.com',
          'Deactivate Test',
          await bcrypt.hash('Pass1234!', 10),
          'citizen',
        ]
      );
      const userId = rows[0].user_id;

      const response = await request(app)
        .patch(`/users/${userId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ isActive: false })
        .expect(200);

      expect(response.body.is_active).toBe(false);
      expect(response).toSatisfyApiSpec();
    });

    it('should not create event when no relevant fields changed', async () => {
      // Create a test user
      const { rows } = await pg.pool.query(
        `INSERT INTO users (email, full_name, password_hash, role, is_active)
         VALUES ($1, $2, $3, $4, TRUE)
         RETURNING user_id`,
        ['no-change@test.com', 'No Change', await bcrypt.hash('Pass1234!', 10), 'officer']
      );
      const userId = rows[0].user_id;

      // Count events before update
      const { rows: beforeRows } = await pg.pool.query(
        `SELECT COUNT(*) FROM outbox WHERE routing_key = 'user.updated'`
      );
      const beforeCount = parseInt(beforeRows[0].count);

      // Update with same role (no actual change)
      await request(app)
        .patch(`/users/${userId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ role: 'officer' })
        .expect(200);

      // Count events after update
      const { rows: afterRows } = await pg.pool.query(
        `SELECT COUNT(*) FROM outbox WHERE routing_key = 'user.updated'`
      );
      const afterCount = parseInt(afterRows[0].count);

      // No new event should be created
      expect(afterCount).toBe(beforeCount);
    });

    it('should create event when relevant field changes', async () => {
      // Create a test user
      const { rows } = await pg.pool.query(
        `INSERT INTO users (email, full_name, password_hash, role, is_active)
         VALUES ($1, $2, $3, $4, TRUE)
         RETURNING user_id`,
        ['real-change@test.com', 'Real Change', await bcrypt.hash('Pass1234!', 10), 'citizen']
      );
      const userId = rows[0].user_id;

      // Count events before update
      const { rows: beforeRows } = await pg.pool.query(
        `SELECT COUNT(*) FROM outbox WHERE routing_key = 'user.updated'`
      );
      const beforeCount = parseInt(beforeRows[0].count);

      // Update role (actual change)
      await request(app)
        .patch(`/users/${userId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ role: 'officer' })
        .expect(200);

      // Count events after update
      const { rows: afterRows } = await pg.pool.query(
        `SELECT COUNT(*) FROM outbox WHERE routing_key = 'user.updated'`
      );
      const afterCount = parseInt(afterRows[0].count);

      // New event should be created
      expect(afterCount).toBe(beforeCount + 1);
    });

    it('should return 404 for non-existent user', async () => {
      const fakeId = '123e4567-e89b-12d3-a456-426614174999';

      const response = await request(app)
        .patch(`/users/${fakeId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ role: 'officer' })
        .expect(404);

      expect(response).toSatisfyApiSpec();
    });

    it('should return 403 for non-admin users', async () => {
      const response = await request(app)
        .patch(`/users/${testOfficerId}`)
        .set('Authorization', `Bearer ${officerToken}`)
        .send({ role: 'admin' })
        .expect(403);

      expect(response).toSatisfyApiSpec();
    });

    it('should return 422 when no fields provided', async () => {
      const response = await request(app)
        .patch(`/users/${testOfficerId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({})
        .expect(422);

      expect(response).toSatisfyApiSpec();
    });
  });
});
