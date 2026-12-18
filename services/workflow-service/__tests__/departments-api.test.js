'use strict';

const request = require('supertest');
const path = require('path');
const jestOpenAPI = require('jest-openapi').default;
const { startPostgres } = require('@civic-link/service-kit/test-utils');
const { createAuth } = require('@civic-link/auth-middleware');
const { makeTestKeys } = require('@civic-link/auth-middleware/test-utils');
const { runMigrations } = require('@civic-link/service-kit');
const { createApp } = require('../src/app');

// Load OpenAPI spec for contract testing
const openapiPath = path.join(__dirname, '../openapi.yaml');
jestOpenAPI(openapiPath);

describe('Departments API', () => {
  let pg;
  let app;
  let testKeys;
  let adminToken;
  let officerToken;
  let citizenToken;

  beforeAll(async () => {
    // Start test database
    pg = await startPostgres({ postgis: false });

    // Run migrations
    const migrationsDir = path.join(__dirname, '../src/migrations');
    await runMigrations(pg.pool, migrationsDir);

    // Setup test keys
    testKeys = makeTestKeys();

    // Generate tokens
    adminToken = testKeys.signToken({ sub: 'admin-id', role: 'admin', departmentId: null });
    officerToken = testKeys.signToken({ sub: 'officer-id', role: 'officer', departmentId: null });
    citizenToken = testKeys.signToken({ sub: 'citizen-id', role: 'citizen', departmentId: null });

    // Create app
    const auth = createAuth({ getKey: testKeys.getKey });
    app = createApp({ pool: pg.pool, auth, config: {} });
  }, 60000);

  afterAll(async () => {
    if (pg) await pg.stop();
  });

  // ─── GET /departments ─────────────────────────────────────────────────────

  describe('GET /departments', () => {
    it('returns seeded departments for any authenticated role', async () => {
      const response = await request(app)
        .get('/departments')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      expect(response.body).toHaveProperty('departments');
      expect(Array.isArray(response.body.departments)).toBe(true);
      // 5 seeded departments
      expect(response.body.departments.length).toBeGreaterThanOrEqual(5);
      expect(response).toSatisfyApiSpec();
    });

    it('allows officer to list departments', async () => {
      const response = await request(app)
        .get('/departments')
        .set('Authorization', `Bearer ${officerToken}`)
        .expect(200);

      expect(response.body.departments.length).toBeGreaterThan(0);
      expect(response).toSatisfyApiSpec();
    });

    it('allows citizen to list departments', async () => {
      const response = await request(app)
        .get('/departments')
        .set('Authorization', `Bearer ${citizenToken}`)
        .expect(200);

      expect(response).toSatisfyApiSpec();
    });

    it('returns 401 when unauthenticated', async () => {
      await request(app).get('/departments').expect(401);
    });
  });

  // ─── POST /departments ────────────────────────────────────────────────────

  describe('POST /departments', () => {
    it('creates a department for admin', async () => {
      const response = await request(app)
        .post('/departments')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: 'Test Department', description: 'A test department' })
        .expect(201);

      expect(response.body).toHaveProperty('id');
      expect(response.body.name).toBe('Test Department');
      expect(response.body.description).toBe('A test department');
      expect(response).toSatisfyApiSpec();
    });

    it('creates a department without description', async () => {
      const response = await request(app)
        .post('/departments')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: 'No Description Dept' })
        .expect(201);

      expect(response.body.name).toBe('No Description Dept');
      expect(response).toSatisfyApiSpec();
    });

    it('returns 409 for duplicate department name', async () => {
      // Create first
      await request(app)
        .post('/departments')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: 'Duplicate Dept' })
        .expect(201);

      // Try to create again
      const response = await request(app)
        .post('/departments')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: 'Duplicate Dept' })
        .expect(409);

      expect(response.body.error.code).toBe('DEPARTMENT_CONFLICT');
      expect(response).toSatisfyApiSpec();
    });

    it('returns 422 for missing name', async () => {
      const response = await request(app)
        .post('/departments')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ description: 'No name provided' })
        .expect(422);

      expect(response).toSatisfyApiSpec();
    });

    it('returns 403 for non-admin (officer)', async () => {
      const response = await request(app)
        .post('/departments')
        .set('Authorization', `Bearer ${officerToken}`)
        .send({ name: 'Officer Dept' })
        .expect(403);

      expect(response).toSatisfyApiSpec();
    });

    it('returns 403 for non-admin (citizen)', async () => {
      const response = await request(app)
        .post('/departments')
        .set('Authorization', `Bearer ${citizenToken}`)
        .send({ name: 'Citizen Dept' })
        .expect(403);

      expect(response).toSatisfyApiSpec();
    });

    it('returns 401 when unauthenticated', async () => {
      await request(app).post('/departments').send({ name: 'Unauthed Dept' }).expect(401);
    });
  });

  // ─── PATCH /departments/:id ───────────────────────────────────────────────

  describe('PATCH /departments/:id', () => {
    let deptId;

    beforeEach(async () => {
      const { rows } = await pg.pool.query(
        `INSERT INTO departments (name, description) VALUES ($1, $2) RETURNING id`,
        [`Update Test ${Date.now()}`, 'Original description']
      );
      deptId = rows[0].id;
    });

    it('updates a department name', async () => {
      const response = await request(app)
        .patch(`/departments/${deptId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: 'Updated Name' })
        .expect(200);

      expect(response.body.name).toBe('Updated Name');
      expect(response).toSatisfyApiSpec();
    });

    it('updates a department description', async () => {
      const response = await request(app)
        .patch(`/departments/${deptId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ description: 'New description' })
        .expect(200);

      expect(response.body.description).toBe('New description');
      expect(response).toSatisfyApiSpec();
    });

    it('returns 404 for unknown department', async () => {
      const response = await request(app)
        .patch('/departments/00000000-0000-0000-0000-000000000000')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: 'Ghost' })
        .expect(404);

      expect(response).toSatisfyApiSpec();
    });

    it('returns 404 (not 500) for a malformed department id', async () => {
      const response = await request(app)
        .patch('/departments/not-a-uuid')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: 'Ghost' })
        .expect(404);

      expect(response.body.error.code).toBe('NOT_FOUND');
    });

    it('returns 409 when new name conflicts with existing department', async () => {
      const response = await request(app)
        .patch(`/departments/${deptId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: 'Roads' }) // seeded name
        .expect(409);

      expect(response).toSatisfyApiSpec();
    });

    it('returns 403 for non-admin', async () => {
      const response = await request(app)
        .patch(`/departments/${deptId}`)
        .set('Authorization', `Bearer ${officerToken}`)
        .send({ name: 'Hacked' })
        .expect(403);

      expect(response).toSatisfyApiSpec();
    });

    it('returns 401 when unauthenticated', async () => {
      await request(app).patch(`/departments/${deptId}`).send({ name: 'Unauthed' }).expect(401);
    });
  });

  // ─── DELETE /departments/:id ──────────────────────────────────────────────

  describe('DELETE /departments/:id', () => {
    it('deletes a department with no active references', async () => {
      const { rows } = await pg.pool.query(
        `INSERT INTO departments (name) VALUES ($1) RETURNING id`,
        [`Delete Me ${Date.now()}`]
      );
      const deptId = rows[0].id;

      const response = await request(app)
        .delete(`/departments/${deptId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      expect(response.body.message).toBeTruthy();
      expect(response).toSatisfyApiSpec();

      // Verify it's gone
      const { rows: remaining } = await pg.pool.query(`SELECT 1 FROM departments WHERE id = $1`, [
        deptId,
      ]);
      expect(remaining.length).toBe(0);
    });

    it('returns 409 when department has an active assignment', async () => {
      const { rows } = await pg.pool.query(
        `INSERT INTO departments (name) VALUES ($1) RETURNING id`,
        [`Active Assignment Dept ${Date.now()}`]
      );
      const deptId = rows[0].id;

      // Insert a current assignment referencing this department
      await pg.pool.query(
        `INSERT INTO assignments (report_id, department_id, assigned_by, is_current)
         VALUES (gen_random_uuid(), $1, gen_random_uuid(), TRUE)`,
        [deptId]
      );

      const response = await request(app)
        .delete(`/departments/${deptId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(409);

      expect(response.body.error.code).toBe('DEPARTMENT_IN_USE');
      expect(response).toSatisfyApiSpec();
    });

    it('returns 409 when department has an active officer', async () => {
      const { rows } = await pg.pool.query(
        `INSERT INTO departments (name) VALUES ($1) RETURNING id`,
        [`Active Officer Dept ${Date.now()}`]
      );
      const deptId = rows[0].id;

      // Insert an active officer in this department
      await pg.pool.query(
        `INSERT INTO officers (user_id, department_id, is_active)
         VALUES (gen_random_uuid(), $1, TRUE)`,
        [deptId]
      );

      const response = await request(app)
        .delete(`/departments/${deptId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(409);

      expect(response.body.error.code).toBe('DEPARTMENT_IN_USE');
      expect(response).toSatisfyApiSpec();
    });

    it('allows deleting when assignment is not current', async () => {
      const { rows } = await pg.pool.query(
        `INSERT INTO departments (name) VALUES ($1) RETURNING id`,
        [`Old Assignment Dept ${Date.now()}`]
      );
      const deptId = rows[0].id;

      // Insert a non-current assignment
      await pg.pool.query(
        `INSERT INTO assignments (report_id, department_id, assigned_by, is_current)
         VALUES (gen_random_uuid(), $1, gen_random_uuid(), FALSE)`,
        [deptId]
      );

      const response = await request(app)
        .delete(`/departments/${deptId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      expect(response).toSatisfyApiSpec();
    });

    it('allows deleting when officer is inactive', async () => {
      const { rows } = await pg.pool.query(
        `INSERT INTO departments (name) VALUES ($1) RETURNING id`,
        [`Inactive Officer Dept ${Date.now()}`]
      );
      const deptId = rows[0].id;

      // Insert an INACTIVE officer
      await pg.pool.query(
        `INSERT INTO officers (user_id, department_id, is_active)
         VALUES (gen_random_uuid(), $1, FALSE)`,
        [deptId]
      );

      const response = await request(app)
        .delete(`/departments/${deptId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      expect(response).toSatisfyApiSpec();
    });

    it('returns 404 for unknown department', async () => {
      const response = await request(app)
        .delete('/departments/00000000-0000-0000-0000-000000000000')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(404);

      expect(response).toSatisfyApiSpec();
    });

    it('returns 404 (not 500) for a malformed department id', async () => {
      const response = await request(app)
        .delete('/departments/not-a-uuid')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(404);

      expect(response.body.error.code).toBe('NOT_FOUND');
    });

    it('returns 403 for non-admin', async () => {
      const { rows } = await pg.pool.query(
        `INSERT INTO departments (name) VALUES ($1) RETURNING id`,
        [`Forbidden Dept ${Date.now()}`]
      );
      const deptId = rows[0].id;

      const response = await request(app)
        .delete(`/departments/${deptId}`)
        .set('Authorization', `Bearer ${officerToken}`)
        .expect(403);

      expect(response).toSatisfyApiSpec();
    });

    it('returns 401 when unauthenticated', async () => {
      await request(app).delete('/departments/00000000-0000-0000-0000-000000000000').expect(401);
    });
  });
});
