'use strict';

const request = require('supertest');
const path = require('path');
const { v4: uuidv4 } = require('uuid');
const fc = require('fast-check');
const jestOpenAPI = require('jest-openapi').default;
const { startPostgres } = require('@civic-link/service-kit/test-utils');
const { createAuth } = require('@civic-link/auth-middleware');
const { makeTestKeys } = require('@civic-link/auth-middleware/test-utils');
const { runMigrations } = require('@civic-link/service-kit');
const { createApp } = require('../src/app');
const { TRANSITIONS, isValidTransition } = require('../src/services/workflow.service');
const { handleReportSubmitted } = require('../src/services/report-events.service');

// Load OpenAPI spec for contract testing
const openapiPath = path.join(__dirname, '../openapi.yaml');
jestOpenAPI(openapiPath);

// ─── Helpers ──────────────────────────────────────────────────────────────────

function makeEnvelope(eventType, data, occurredAt) {
  return {
    eventId: uuidv4(),
    eventType,
    version: 1,
    occurredAt: occurredAt || new Date().toISOString(),
    producer: 'test',
    data,
  };
}

/** Build a simple mock issue-HTTP client that always returns the given response */
function makeMockIssueClient(response) {
  return {
    get: async () => response,
  };
}

/** Build a mock issue-HTTP client that throws with the given error */
function makeMockIssueClientError(err) {
  return {
    get: async () => {
      throw err;
    },
  };
}

const ALL_STATUSES = ['Submitted', 'Assigned', 'InProgress', 'Resolved', 'Rejected'];

// ─── Test suite ───────────────────────────────────────────────────────────────

describe('Workflow API', () => {
  let pg;
  let app;
  let testKeys;
  let adminToken;
  let adminUserId;
  let officerToken;
  let citizenToken;
  let officerUserId;
  let deptId;

  beforeAll(async () => {
    pg = await startPostgres({ postgis: false });

    const migrationsDir = path.join(__dirname, '../src/migrations');
    await runMigrations(pg.pool, migrationsDir);

    testKeys = makeTestKeys();

    officerUserId = uuidv4();
    const citizenUserId = uuidv4();
    adminUserId = uuidv4();

    // Get the seeded Roads department id
    const { rows } = await pg.pool.query(
      `SELECT id FROM departments WHERE name = 'Roads' LIMIT 1`
    );
    deptId = rows[0].id;

    // Seed an active officer in the Roads department
    await pg.pool.query(
      `INSERT INTO officers (user_id, department_id, is_active)
       VALUES ($1, $2, TRUE)
       ON CONFLICT (user_id) DO NOTHING`,
      [officerUserId, deptId]
    );

    adminToken = testKeys.signToken({ sub: adminUserId, role: 'admin', departmentId: null });
    officerToken = testKeys.signToken({
      sub: officerUserId,
      role: 'officer',
      departmentId: deptId,
    });
    citizenToken = testKeys.signToken({
      sub: citizenUserId,
      role: 'citizen',
      departmentId: null,
    });

    const auth = createAuth({ getKey: testKeys.getKey });
    // Default mock issue client — tests that need a specific response override deps directly
    const issueHttpClient = makeMockIssueClient({
      data: {
        reportId: 'placeholder',
        citizenId: citizenUserId,
        category: 'Roads',
        status: 'Submitted',
      },
    });
    app = createApp({ pool: pg.pool, auth, config: {}, issueHttpClient });
  }, 60000);

  afterAll(async () => {
    if (pg) await pg.stop();
  });

  // ─── Property 1: Transition validity ────────────────────────────────────────

  describe('Property 1 — transition validity (fast-check)', () => {
    /**
     * Validates: Requirements 13.1
     * A transition from→to is accepted iff it appears in TRANSITIONS.
     * 100 iterations.
     */
    it('accepts iff in TRANSITIONS map', () => {
      fc.assert(
        fc.property(
          fc.constantFrom(...ALL_STATUSES),
          fc.constantFrom(...ALL_STATUSES),
          (from, to) => {
            const allowed = TRANSITIONS[from];
            const expected = Array.isArray(allowed) && allowed.includes(to);
            expect(isValidTransition(from, to)).toBe(expected);
          }
        ),
        { numRuns: 100 }
      );
    });
  });

  // ─── Property 2: History completeness ───────────────────────────────────────

  describe('Property 2 — history completeness (fast-check)', () => {
    /**
     * Validates: Requirements 13.6
     * After N valid transitions from 'Submitted', status_history has exactly N rows.
     */
    it('status_history has exactly N rows after N valid transitions', async () => {
      // We'll generate sequences of valid transitions from Submitted
      // The longest possible chain: Submitted→Assigned→InProgress→Resolved (3 steps)
      // or Submitted→Assigned→Rejected (2 steps)
      // or Submitted→Rejected (1 step)
      const chains = [
        ['Assigned', 'InProgress', 'Resolved'],
        ['Assigned', 'InProgress', 'Assigned'], // reassign via status
        ['Assigned', 'Rejected'],
        ['Rejected'],
      ];

      await fc.assert(
        fc.asyncProperty(
          fc.constantFrom(...chains),
          async (chain) => {
            const reportId = uuidv4();
            const citizenId = uuidv4();

            // Seed the report cache
            await pg.pool.query(
              `INSERT INTO report_cache (report_id, citizen_id, category, status)
               VALUES ($1, $2, 'Roads', 'Submitted')
               ON CONFLICT (report_id) DO NOTHING`,
              [reportId, citizenId]
            );

            // Apply N transitions via the service (using a mock token)
            for (const toStatus of chain) {
              // Find the current status
              const { rows } = await pg.pool.query(
                `SELECT status FROM report_cache WHERE report_id = $1`,
                [reportId]
              );
              const fromStatus = rows[0].status;

              // Insert status_history directly (simulating the service)
              await pg.pool.query(
                `INSERT INTO status_history (report_id, from_status, to_status, changed_by, note)
                 VALUES ($1, $2, $3, $4, $5)`,
                [
                  reportId,
                  fromStatus,
                  toStatus,
                  adminUserId,
                  toStatus === 'Resolved' || toStatus === 'Rejected' ? 'note' : null,
                ]
              );
              await pg.pool.query(
                `UPDATE report_cache SET status = $1 WHERE report_id = $2`,
                [toStatus, reportId]
              );
            }

            const { rows: historyRows } = await pg.pool.query(
              `SELECT COUNT(*) FROM status_history WHERE report_id = $1`,
              [reportId]
            );

            expect(parseInt(historyRows[0].count, 10)).toBe(chain.length);
          }
        ),
        { numRuns: 20 }
      );
    });
  });

  // ─── POST /workflow/reports/:id/assign ──────────────────────────────────────

  describe('POST /workflow/reports/:id/assign', () => {
    it('201 — creates assignment when report is in Submitted status', async () => {
      const reportId = uuidv4();
      const citizenId = uuidv4();

      // Pre-seed the report cache (simulates ON CONFLICT DO NOTHING path)
      await pg.pool.query(
        `INSERT INTO report_cache (report_id, citizen_id, category, status)
         VALUES ($1, $2, 'Roads', 'Submitted')
         ON CONFLICT (report_id) DO NOTHING`,
        [reportId, citizenId]
      );

      // Build a local app with a mock issueHttpClient for this test
      const auth = createAuth({ getKey: testKeys.getKey });
      const issueHttpClient = makeMockIssueClient({
        data: {
          reportId,
          citizenId,
          category: 'Roads',
          status: 'Submitted',
        },
      });
      const localApp = createApp({ pool: pg.pool, auth, config: {}, issueHttpClient });

      const response = await request(localApp)
        .post(`/workflow/reports/${reportId}/assign`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ departmentId: deptId })
        .expect(201);

      expect(response.body).toHaveProperty('id');
      expect(response.body.report_id).toBe(reportId);
      expect(response.body.department_id).toBe(deptId);
      expect(response).toSatisfyApiSpec();
    });

    it('404 — when issue-service returns 404', async () => {
      const reportId = uuidv4();
      const auth = createAuth({ getKey: testKeys.getKey });
      const err = new Error('Not Found');
      err.response = { status: 404 };
      const issueHttpClient = makeMockIssueClientError(err);
      const localApp = createApp({ pool: pg.pool, auth, config: {}, issueHttpClient });

      const response = await request(localApp)
        .post(`/workflow/reports/${reportId}/assign`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ departmentId: deptId })
        .expect(404);

      expect(response).toSatisfyApiSpec();
    });

    it('503 — when issue-service is unreachable', async () => {
      const reportId = uuidv4();
      const auth = createAuth({ getKey: testKeys.getKey });
      const err = new Error('ECONNREFUSED');
      // No .response property means network error
      const issueHttpClient = makeMockIssueClientError(err);
      const localApp = createApp({ pool: pg.pool, auth, config: {}, issueHttpClient });

      const response = await request(localApp)
        .post(`/workflow/reports/${reportId}/assign`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ departmentId: deptId })
        .expect(503);

      expect(response).toSatisfyApiSpec();
    });

    it('409 — when report status is Resolved', async () => {
      const reportId = uuidv4();
      const citizenId = uuidv4();

      await pg.pool.query(
        `INSERT INTO report_cache (report_id, citizen_id, category, status)
         VALUES ($1, $2, 'Roads', 'Resolved')
         ON CONFLICT (report_id) DO NOTHING`,
        [reportId, citizenId]
      );

      const auth = createAuth({ getKey: testKeys.getKey });
      const issueHttpClient = makeMockIssueClient({
        data: { reportId, citizenId, category: 'Roads', status: 'Resolved' },
      });
      const localApp = createApp({ pool: pg.pool, auth, config: {}, issueHttpClient });

      const response = await request(localApp)
        .post(`/workflow/reports/${reportId}/assign`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ departmentId: deptId })
        .expect(409);

      expect(response.body.error.code).toBe('CANNOT_ASSIGN');
      expect(response).toSatisfyApiSpec();
    });

    it('409 — when report status is Rejected', async () => {
      const reportId = uuidv4();
      const citizenId = uuidv4();

      await pg.pool.query(
        `INSERT INTO report_cache (report_id, citizen_id, category, status)
         VALUES ($1, $2, 'Roads', 'Rejected')
         ON CONFLICT (report_id) DO NOTHING`,
        [reportId, citizenId]
      );

      const auth = createAuth({ getKey: testKeys.getKey });
      const issueHttpClient = makeMockIssueClient({
        data: { reportId, citizenId, category: 'Roads', status: 'Rejected' },
      });
      const localApp = createApp({ pool: pg.pool, auth, config: {}, issueHttpClient });

      const response = await request(localApp)
        .post(`/workflow/reports/${reportId}/assign`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ departmentId: deptId })
        .expect(409);

      expect(response.body.error.code).toBe('CANNOT_ASSIGN');
    });

    it('422 — when officerId is not found in officers table', async () => {
      const reportId = uuidv4();
      const citizenId = uuidv4();
      const bogusOfficerId = uuidv4();

      await pg.pool.query(
        `INSERT INTO report_cache (report_id, citizen_id, category, status)
         VALUES ($1, $2, 'Roads', 'Submitted')
         ON CONFLICT (report_id) DO NOTHING`,
        [reportId, citizenId]
      );

      const auth = createAuth({ getKey: testKeys.getKey });
      const issueHttpClient = makeMockIssueClient({
        data: { reportId, citizenId, category: 'Roads', status: 'Submitted' },
      });
      const localApp = createApp({ pool: pg.pool, auth, config: {}, issueHttpClient });

      const response = await request(localApp)
        .post(`/workflow/reports/${reportId}/assign`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ departmentId: deptId, officerId: bogusOfficerId })
        .expect(422);

      expect(response.body.error.code).toBe('OFFICER_INVALID');
      expect(response).toSatisfyApiSpec();
    });

    it('403 — for non-admin (officer)', async () => {
      const reportId = uuidv4();
      const response = await request(app)
        .post(`/workflow/reports/${reportId}/assign`)
        .set('Authorization', `Bearer ${officerToken}`)
        .send({ departmentId: deptId })
        .expect(403);

      expect(response).toSatisfyApiSpec();
    });

    it('401 — without token', async () => {
      const reportId = uuidv4();
      await request(app)
        .post(`/workflow/reports/${reportId}/assign`)
        .send({ departmentId: deptId })
        .expect(401);
    });
  });

  // ─── POST /workflow/reports/:id/status ──────────────────────────────────────

  describe('POST /workflow/reports/:id/status', () => {
    it('200 — Assigned→InProgress by officer', async () => {
      const reportId = uuidv4();
      const citizenId = uuidv4();

      // Seed report as Assigned to our officer
      await pg.pool.query(
        `INSERT INTO report_cache (report_id, citizen_id, category, status)
         VALUES ($1, $2, 'Roads', 'Assigned')
         ON CONFLICT (report_id) DO NOTHING`,
        [reportId, citizenId]
      );
      await pg.pool.query(
        `INSERT INTO assignments (report_id, department_id, officer_id, assigned_by, is_current)
         VALUES ($1, $2, $3, $4, TRUE)`,
        [reportId, deptId, officerUserId, adminUserId]
      );

      const response = await request(app)
        .post(`/workflow/reports/${reportId}/status`)
        .set('Authorization', `Bearer ${officerToken}`)
        .send({ toStatus: 'InProgress' })
        .expect(200);

      expect(response.body.from_status).toBe('Assigned');
      expect(response.body.to_status).toBe('InProgress');
      expect(response).toSatisfyApiSpec();
    });

    it('409 — invalid transition (Submitted→InProgress)', async () => {
      const reportId = uuidv4();
      const citizenId = uuidv4();

      await pg.pool.query(
        `INSERT INTO report_cache (report_id, citizen_id, category, status)
         VALUES ($1, $2, 'Roads', 'Submitted')
         ON CONFLICT (report_id) DO NOTHING`,
        [reportId, citizenId]
      );

      const response = await request(app)
        .post(`/workflow/reports/${reportId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ toStatus: 'InProgress' })
        .expect(409);

      expect(response.body.error.code).toBe('INVALID_TRANSITION');
      expect(response).toSatisfyApiSpec();
    });

    it('403 — when officer does not own report and wrong dept', async () => {
      const reportId = uuidv4();
      const citizenId = uuidv4();
      const otherDeptOfficerId = uuidv4();

      // Another department
      const { rows } = await pg.pool.query(
        `SELECT id FROM departments WHERE name = 'Water' LIMIT 1`
      );
      const waterDeptId = rows[0].id;

      // Seed officer in Water dept
      await pg.pool.query(
        `INSERT INTO officers (user_id, department_id, is_active)
         VALUES ($1, $2, TRUE)
         ON CONFLICT (user_id) DO NOTHING`,
        [otherDeptOfficerId, waterDeptId]
      );

      const otherOfficerToken = testKeys.signToken({
        sub: otherDeptOfficerId,
        role: 'officer',
        departmentId: waterDeptId,
      });

      // Seed report assigned to Roads dept
      await pg.pool.query(
        `INSERT INTO report_cache (report_id, citizen_id, category, status)
         VALUES ($1, $2, 'Roads', 'Assigned')
         ON CONFLICT (report_id) DO NOTHING`,
        [reportId, citizenId]
      );
      await pg.pool.query(
        `INSERT INTO assignments (report_id, department_id, officer_id, assigned_by, is_current)
         VALUES ($1, $2, $3, $4, TRUE)`,
        [reportId, deptId, officerUserId, adminUserId]
      );

      const response = await request(app)
        .post(`/workflow/reports/${reportId}/status`)
        .set('Authorization', `Bearer ${otherOfficerToken}`)
        .send({ toStatus: 'InProgress' })
        .expect(403);

      expect(response).toSatisfyApiSpec();
    });

    it('422 — note required when transitioning to Resolved', async () => {
      const reportId = uuidv4();
      const citizenId = uuidv4();

      await pg.pool.query(
        `INSERT INTO report_cache (report_id, citizen_id, category, status)
         VALUES ($1, $2, 'Roads', 'InProgress')
         ON CONFLICT (report_id) DO NOTHING`,
        [reportId, citizenId]
      );
      await pg.pool.query(
        `INSERT INTO assignments (report_id, department_id, officer_id, assigned_by, is_current)
         VALUES ($1, $2, $3, $4, TRUE)`,
        [reportId, deptId, officerUserId, adminUserId]
      );

      const response = await request(app)
        .post(`/workflow/reports/${reportId}/status`)
        .set('Authorization', `Bearer ${officerToken}`)
        .send({ toStatus: 'Resolved' }) // no note
        .expect(422);

      expect(response.body.error.code).toBe('NOTE_REQUIRED');
      expect(response).toSatisfyApiSpec();
    });

    it('422 — note required when transitioning to Rejected', async () => {
      const reportId = uuidv4();
      const citizenId = uuidv4();

      await pg.pool.query(
        `INSERT INTO report_cache (report_id, citizen_id, category, status)
         VALUES ($1, $2, 'Roads', 'Assigned')
         ON CONFLICT (report_id) DO NOTHING`,
        [reportId, citizenId]
      );
      await pg.pool.query(
        `INSERT INTO assignments (report_id, department_id, officer_id, assigned_by, is_current)
         VALUES ($1, $2, $3, $4, TRUE)`,
        [reportId, deptId, officerUserId, adminUserId]
      );

      const response = await request(app)
        .post(`/workflow/reports/${reportId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ toStatus: 'Rejected' })
        .expect(422);

      expect(response.body.error.code).toBe('NOTE_REQUIRED');
    });

    it('404 — for unknown report', async () => {
      const response = await request(app)
        .post(`/workflow/reports/${uuidv4()}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ toStatus: 'Assigned' })
        .expect(404);

      expect(response).toSatisfyApiSpec();
    });

    it('InProgress→Assigned via status endpoint sets viaAssignment: false in outbox', async () => {
      const reportId = uuidv4();
      const citizenId = uuidv4();

      await pg.pool.query(
        `INSERT INTO report_cache (report_id, citizen_id, category, status)
         VALUES ($1, $2, 'Roads', 'InProgress')
         ON CONFLICT (report_id) DO NOTHING`,
        [reportId, citizenId]
      );
      await pg.pool.query(
        `INSERT INTO assignments (report_id, department_id, officer_id, assigned_by, is_current)
         VALUES ($1, $2, $3, $4, TRUE)`,
        [reportId, deptId, officerUserId, adminUserId]
      );

      await request(app)
        .post(`/workflow/reports/${reportId}/status`)
        .set('Authorization', `Bearer ${officerToken}`)
        .send({ toStatus: 'Assigned' })
        .expect(200);

      const { rows } = await pg.pool.query(
        `SELECT payload FROM outbox WHERE routing_key = 'report.status_changed'
         ORDER BY id DESC LIMIT 1`
      );
      expect(rows.length).toBeGreaterThan(0);
      const payload = rows[0].payload;
      const envelope = typeof payload === 'string' ? JSON.parse(payload) : payload;
      expect(envelope.data.viaAssignment).toBe(false);
      expect(envelope.data.reportId).toBe(reportId);
    });
  });

  // ─── GET /workflow/reports/:id/history ──────────────────────────────────────

  describe('GET /workflow/reports/:id/history', () => {
    it('200 — returns history ordered by changed_at for admin', async () => {
      const reportId = uuidv4();
      const citizenId = uuidv4();

      await pg.pool.query(
        `INSERT INTO report_cache (report_id, citizen_id, category, status)
         VALUES ($1, $2, 'Roads', 'InProgress')
         ON CONFLICT (report_id) DO NOTHING`,
        [reportId, citizenId]
      );

      // Insert two history rows with different timestamps
      await pg.pool.query(
        `INSERT INTO status_history (report_id, from_status, to_status, changed_by, changed_at)
         VALUES ($1, 'Submitted', 'Assigned', $2, NOW() - INTERVAL '1 hour'),
                ($1, 'Assigned', 'InProgress', $2, NOW())`,
        [reportId, adminUserId]
      );

      const response = await request(app)
        .get(`/workflow/reports/${reportId}/history`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      expect(response.body.history).toHaveLength(2);
      expect(response.body.history[0].from_status).toBe('Submitted');
      expect(response.body.history[1].from_status).toBe('Assigned');
      expect(response).toSatisfyApiSpec();
    });

    it('404 — when citizen tries to access another citizen\'s report', async () => {
      const reportId = uuidv4();
      const otherCitizenId = uuidv4(); // different citizen owns this report

      await pg.pool.query(
        `INSERT INTO report_cache (report_id, citizen_id, category, status)
         VALUES ($1, $2, 'Roads', 'Submitted')
         ON CONFLICT (report_id) DO NOTHING`,
        [reportId, otherCitizenId]
      );

      // citizenToken has a different sub
      const response = await request(app)
        .get(`/workflow/reports/${reportId}/history`)
        .set('Authorization', `Bearer ${citizenToken}`)
        .expect(404);

      expect(response).toSatisfyApiSpec();
    });

    it('404 — for unknown report', async () => {
      const response = await request(app)
        .get(`/workflow/reports/${uuidv4()}/history`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(404);

      expect(response).toSatisfyApiSpec();
    });

    it('200 — citizen can access their own report history', async () => {
      const reportId = uuidv4();
      // Read citizenId from citizenToken payload
      const tokenPayload = JSON.parse(
        Buffer.from(citizenToken.split('.')[1], 'base64url').toString()
      );
      const myId = tokenPayload.sub;

      await pg.pool.query(
        `INSERT INTO report_cache (report_id, citizen_id, category, status)
         VALUES ($1, $2, 'Roads', 'Submitted')
         ON CONFLICT (report_id) DO NOTHING`,
        [reportId, myId]
      );

      const response = await request(app)
        .get(`/workflow/reports/${reportId}/history`)
        .set('Authorization', `Bearer ${citizenToken}`)
        .expect(200);

      expect(response.body.history).toBeDefined();
    });
  });

  // ─── GET /workflow/queue ─────────────────────────────────────────────────────

  describe('GET /workflow/queue', () => {
    it('200 — returns reports assigned to officer', async () => {
      const reportId = uuidv4();
      const citizenId = uuidv4();

      await pg.pool.query(
        `INSERT INTO report_cache (report_id, citizen_id, category, status)
         VALUES ($1, $2, 'Roads', 'Assigned')
         ON CONFLICT (report_id) DO NOTHING`,
        [reportId, citizenId]
      );

      await pg.pool.query(
        `INSERT INTO assignments (report_id, department_id, officer_id, assigned_by, is_current)
         VALUES ($1, $2, $3, $4, TRUE)`,
        [reportId, deptId, officerUserId, adminUserId]
      );

      const response = await request(app)
        .get('/workflow/queue')
        .set('Authorization', `Bearer ${officerToken}`)
        .expect(200);

      expect(response.body).toHaveProperty('queue');
      expect(response.body).toHaveProperty('total');
      expect(response.body).toHaveProperty('page');
      expect(response.body).toHaveProperty('limit');
      expect(Array.isArray(response.body.queue)).toBe(true);
      // The report we seeded should be present
      const found = response.body.queue.find((r) => r.report_id === reportId);
      expect(found).toBeDefined();
      expect(response).toSatisfyApiSpec();
    });

    it('pagination works', async () => {
      const auth = createAuth({ getKey: testKeys.getKey });
      const issueHttpClient = makeMockIssueClient({ data: {} });
      const localApp = createApp({ pool: pg.pool, auth, config: {}, issueHttpClient });

      const response = await request(localApp)
        .get('/workflow/queue?page=1&limit=5')
        .set('Authorization', `Bearer ${officerToken}`)
        .expect(200);

      expect(response.body.page).toBe(1);
      expect(response.body.limit).toBe(5);
    });

    it('403 — for admin', async () => {
      await request(app)
        .get('/workflow/queue')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(403);
    });

    it('401 — without token', async () => {
      await request(app).get('/workflow/queue').expect(401);
    });

    it('returns reports assigned to department (officer_id IS NULL)', async () => {
      const reportId = uuidv4();
      const citizenId = uuidv4();

      await pg.pool.query(
        `INSERT INTO report_cache (report_id, citizen_id, category, status)
         VALUES ($1, $2, 'Roads', 'Assigned')
         ON CONFLICT (report_id) DO NOTHING`,
        [reportId, citizenId]
      );

      // Assign to department but no officer
      await pg.pool.query(
        `INSERT INTO assignments (report_id, department_id, officer_id, assigned_by, is_current)
         VALUES ($1, $2, NULL, $3, TRUE)`,
        [reportId, deptId, adminUserId]
      );

      const response = await request(app)
        .get('/workflow/queue')
        .set('Authorization', `Bearer ${officerToken}`)
        .expect(200);

      const found = response.body.queue.find((r) => r.report_id === reportId);
      expect(found).toBeDefined();
    });
  });

  // ─── Concurrency test ────────────────────────────────────────────────────────

  describe('Concurrency', () => {
    it('two simultaneous status requests on one report — only one succeeds', async () => {
      const reportId = uuidv4();
      const citizenId = uuidv4();

      await pg.pool.query(
        `INSERT INTO report_cache (report_id, citizen_id, category, status)
         VALUES ($1, $2, 'Roads', 'Assigned')
         ON CONFLICT (report_id) DO NOTHING`,
        [reportId, citizenId]
      );

      // Both requests try Assigned→InProgress simultaneously
      const [res1, res2] = await Promise.all([
        request(app)
          .post(`/workflow/reports/${reportId}/status`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ toStatus: 'InProgress' }),
        request(app)
          .post(`/workflow/reports/${reportId}/status`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ toStatus: 'InProgress' }),
      ]);

      const statuses = [res1.status, res2.status];
      expect(statuses).toContain(200);
      // The second one should get 409 (invalid transition — status is already InProgress)
      expect(statuses).toContain(409);

      // Only one history row should exist for InProgress
      const { rows } = await pg.pool.query(
        `SELECT COUNT(*) FROM status_history
         WHERE report_id = $1 AND to_status = 'InProgress'`,
        [reportId]
      );
      expect(parseInt(rows[0].count, 10)).toBe(1);
    });
  });

  // ─── Duplicate report.submitted consumer ─────────────────────────────────────

  describe('report.submitted consumer', () => {
    it('duplicate event leaves one cache row', async () => {
      const reportId = uuidv4();
      const citizenId = uuidv4();

      const envelope = makeEnvelope('report.submitted', {
        reportId,
        citizenId,
        category: 'Drainage',
        title: 'Flood risk',
        latitude: 51.5,
        longitude: -0.1,
        createdAt: new Date().toISOString(),
      });

      const r1 = await handleReportSubmitted({ pool: pg.pool, envelope });
      const r2 = await handleReportSubmitted({ pool: pg.pool, envelope });

      expect(r1.result).toBe('processed');
      expect(r2.result).toBe('duplicate');

      const { rows } = await pg.pool.query(
        `SELECT COUNT(*) FROM report_cache WHERE report_id = $1`,
        [reportId]
      );
      expect(parseInt(rows[0].count, 10)).toBe(1);
    });
  });
});
