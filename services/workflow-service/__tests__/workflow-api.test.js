'use strict';

const request = require('supertest');
const http = require('http');
const path = require('path');
const { randomUUID: uuidv4 } = require('crypto');
const fc = require('fast-check');
const jestOpenAPI = require('jest-openapi').default;
const { startPostgres } = require('@civic-link/service-kit/test-utils');
const { createAuth } = require('@civic-link/auth-middleware');
const { makeTestKeys } = require('@civic-link/auth-middleware/test-utils');
const { runMigrations } = require('@civic-link/service-kit');
const { createApp } = require('../src/app');
const { TRANSITIONS, changeStatus } = require('../src/services/workflow.service');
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
    const { rows } = await pg.pool.query(`SELECT id FROM departments WHERE name = 'Roads' LIMIT 1`);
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

  describe('Feature: civic-link, Property 1: Status transition validity', () => {
    /**
     * Validates: Requirements 13.1
     * For any report status and attempted transition, the real changeStatus
     * service accepts iff the pair appears in TRANSITIONS and otherwise rejects
     * with 409 INVALID_TRANSITION. 100 iterations.
     */
    it('changeStatus accepts iff the transition appears in TRANSITIONS', async () => {
      await fc.assert(
        fc.asyncProperty(
          fc.constantFrom(...ALL_STATUSES),
          fc.constantFrom(...ALL_STATUSES),
          async (fromStatus, toStatus) => {
            const reportId = uuidv4();
            const expected =
              Array.isArray(TRANSITIONS[fromStatus]) && TRANSITIONS[fromStatus].includes(toStatus);

            await pg.pool.query(
              `INSERT INTO report_cache (report_id, citizen_id, category, status)
               VALUES ($1, $2, 'Roads', $3)`,
              [reportId, uuidv4(), fromStatus]
            );

            try {
              if (expected) {
                const row = await changeStatus({
                  pool: pg.pool,
                  reportId,
                  body: { toStatus, note: 'Transition test note' },
                  user: { sub: adminUserId, role: 'admin' },
                });
                expect(row.from_status).toBe(fromStatus);
                expect(row.to_status).toBe(toStatus);
              } else {
                await expect(
                  changeStatus({
                    pool: pg.pool,
                    reportId,
                    body: { toStatus, note: 'Transition test note' },
                    user: { sub: adminUserId, role: 'admin' },
                  })
                ).rejects.toMatchObject({
                  status: 409,
                  code: 'INVALID_TRANSITION',
                });
              }
            } finally {
              await pg.pool.query('DELETE FROM status_history WHERE report_id = $1', [reportId]);
              await pg.pool.query(`DELETE FROM outbox WHERE payload->>'reportId' = $1`, [reportId]);
              await pg.pool.query('DELETE FROM report_cache WHERE report_id = $1', [reportId]);
            }
          }
        ),
        { numRuns: 100 }
      );
    }, 120000);
  });

  // ─── Property 2: History completeness ───────────────────────────────────────

  describe('Feature: civic-link, Property 2: Status history completeness', () => {
    /**
     * Validates: Requirements 13.6
     * After N valid transitions from 'Submitted', status_history has exactly N rows
     * and the audit trail matches the applied sequence without gaps or duplicates.
     */
    it('status_history has exactly N rows after N valid transitions through changeStatus', async () => {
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
        fc.asyncProperty(fc.constantFrom(...chains), async (chain) => {
          const reportId = uuidv4();
          const citizenId = uuidv4();

          // Seed the report cache (normally populated from report.submitted)
          await pg.pool.query(
            `INSERT INTO report_cache (report_id, citizen_id, category, status)
               VALUES ($1, $2, 'Roads', 'Submitted')
               ON CONFLICT (report_id) DO NOTHING`,
            [reportId, citizenId]
          );

          try {
            // Apply N transitions through the real status service
            for (const toStatus of chain) {
              const body = { toStatus };
              if (toStatus === 'Resolved' || toStatus === 'Rejected') {
                body.note = 'Transition note';
              }
              await changeStatus({
                pool: pg.pool,
                reportId,
                body,
                user: { sub: adminUserId, role: 'admin' },
              });
            }

            const { rows: historyRows } = await pg.pool.query(
              `SELECT from_status, to_status FROM status_history
               WHERE report_id = $1 ORDER BY changed_at ASC`,
              [reportId]
            );

            expect(historyRows).toHaveLength(chain.length);
            expect(historyRows.map((r) => r.to_status)).toEqual(chain);

            // Every transition must start from the previous status
            const expectedFrom = ['Submitted', ...chain.slice(0, -1)];
            expect(historyRows.map((r) => r.from_status)).toEqual(expectedFrom);
          } finally {
            await pg.pool.query('DELETE FROM status_history WHERE report_id = $1', [reportId]);
            await pg.pool.query('DELETE FROM report_cache WHERE report_id = $1', [reportId]);
            await pg.pool.query(`DELETE FROM outbox WHERE payload->'data'->>'reportId' = $1`, [
              reportId,
            ]);
          }
        }),
        { numRuns: 100 }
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

    it('409 — when issue-service reports Rejected and no cache row exists yet', async () => {
      const reportId = uuidv4();
      const citizenId = uuidv4();

      // No pre-seeded report_cache row: the cache must be seeded with the
      // authoritative status from the issue-service response.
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
      const { rows } = await pg.pool.query('SELECT status FROM report_cache WHERE report_id = $1', [
        reportId,
      ]);
      expect(rows).toHaveLength(1);
      expect(rows[0].status).toBe('Rejected');
    });

    it('201 — accepts explicit null officerId (OpenAPI nullable)', async () => {
      const reportId = uuidv4();
      const citizenId = uuidv4();

      const auth = createAuth({ getKey: testKeys.getKey });
      const issueHttpClient = makeMockIssueClient({
        data: { reportId, citizenId, category: 'Roads', status: 'Submitted' },
      });
      const localApp = createApp({ pool: pg.pool, auth, config: {}, issueHttpClient });

      const response = await request(localApp)
        .post(`/workflow/reports/${reportId}/assign`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ departmentId: deptId, officerId: null })
        .expect(201);

      expect(response.body.officer_id).toBeNull();
      expect(response).toSatisfyApiSpec();
    });

    it('201 — reassigning an InProgress report publishes both events with viaAssignment: true', async () => {
      const reportId = uuidv4();
      const citizenId = uuidv4();

      // Existing current assignment that should be expired on reassignment
      await pg.pool.query(
        `INSERT INTO assignments (report_id, department_id, officer_id, assigned_by, is_current)
         VALUES ($1, $2, $3, $4, TRUE)`,
        [reportId, deptId, officerUserId, adminUserId]
      );

      const auth = createAuth({ getKey: testKeys.getKey });
      const issueHttpClient = makeMockIssueClient({
        data: { reportId, citizenId, category: 'Roads', status: 'InProgress' },
      });
      const localApp = createApp({ pool: pg.pool, auth, config: {}, issueHttpClient });

      await request(localApp)
        .post(`/workflow/reports/${reportId}/assign`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ departmentId: deptId })
        .expect(201);

      const { rows } = await pg.pool.query(
        `SELECT routing_key, payload FROM outbox
         WHERE payload->'data'->>'reportId' = $1 ORDER BY id ASC`,
        [reportId]
      );
      const outboxEntries = rows.map((r) => ({
        routingKey: r.routing_key,
        envelope: typeof r.payload === 'string' ? JSON.parse(r.payload) : r.payload,
      }));
      const assigned = outboxEntries.find((e) => e.routingKey === 'report.assigned');
      const statusChanged = outboxEntries.find((e) => e.routingKey === 'report.status_changed');

      expect(assigned).toBeDefined();
      expect(statusChanged).toBeDefined();
      expect(assigned.envelope.data.citizenId).toBe(citizenId);
      expect(statusChanged.envelope.data.citizenId).toBe(citizenId);
      expect(statusChanged.envelope.data.fromStatus).toBe('InProgress');
      expect(statusChanged.envelope.data.toStatus).toBe('Assigned');
      expect(statusChanged.envelope.data.viaAssignment).toBe(true);

      const { rows: historyRows } = await pg.pool.query(
        `SELECT from_status, to_status FROM status_history WHERE report_id = $1`,
        [reportId]
      );
      expect(historyRows).toHaveLength(1);
      expect(historyRows[0]).toEqual({ from_status: 'InProgress', to_status: 'Assigned' });

      const { rows: cacheRows } = await pg.pool.query(
        'SELECT status, department_id FROM report_cache WHERE report_id = $1',
        [reportId]
      );
      expect(cacheRows[0].status).toBe('Assigned');
      expect(cacheRows[0].department_id).toBe(deptId);

      const { rows: assignments } = await pg.pool.query(
        `SELECT is_current FROM assignments WHERE report_id = $1 ORDER BY assigned_at ASC`,
        [reportId]
      );
      expect(assignments.filter((a) => a.is_current)).toHaveLength(1);
      expect(assignments.length).toBeGreaterThanOrEqual(2);
    });

    it('404 — malformed report id returns 404 instead of a database error', async () => {
      const response = await request(app)
        .post('/workflow/reports/not-a-uuid/assign')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ departmentId: deptId })
        .expect(404);

      expect(response.body.error.code).toBe('NOT_FOUND');
    });

    it('422 — when departmentId does not exist', async () => {
      const reportId = uuidv4();
      const citizenId = uuidv4();
      const auth = createAuth({ getKey: testKeys.getKey });
      const issueHttpClient = makeMockIssueClient({
        data: { reportId, citizenId, category: 'Roads', status: 'Submitted' },
      });
      const localApp = createApp({ pool: pg.pool, auth, config: {}, issueHttpClient });

      const response = await request(localApp)
        .post(`/workflow/reports/${reportId}/assign`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ departmentId: uuidv4() })
        .expect(422);

      expect(response.body.error.code).toBe('VALIDATION_ERROR');
      expect(response).toSatisfyApiSpec();
    });

    it('503 — when issue-service request times out', async () => {
      const reportId = uuidv4();
      const auth = createAuth({ getKey: testKeys.getKey });
      const err = new Error('timeout of 5000ms exceeded');
      err.code = 'ECONNABORTED';
      const issueHttpClient = makeMockIssueClientError(err);
      const localApp = createApp({ pool: pg.pool, auth, config: {}, issueHttpClient });

      const response = await request(localApp)
        .post(`/workflow/reports/${reportId}/assign`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ departmentId: deptId })
        .expect(503);

      expect(response.body.error.code).toBe('SERVICE_UNAVAILABLE');
      expect(response).toSatisfyApiSpec();
    });

    it('201 — forwards the caller Authorization header to issue-service', async () => {
      const reportId = uuidv4();
      const citizenId = uuidv4();
      let receivedAuthorization = null;

      const stub = http.createServer((req, res) => {
        receivedAuthorization = req.headers.authorization;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            reportId,
            citizenId,
            category: 'Roads',
            status: 'Submitted',
          })
        );
      });
      await new Promise((resolve) => stub.listen(0, '127.0.0.1', resolve));
      const { port } = stub.address();

      try {
        const auth = createAuth({ getKey: testKeys.getKey });
        const localApp = createApp({
          pool: pg.pool,
          auth,
          config: { issueServiceUrl: `http://127.0.0.1:${port}` },
        });

        await request(localApp)
          .post(`/workflow/reports/${reportId}/assign`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ departmentId: deptId })
          .expect(201);

        expect(receivedAuthorization).toBe(`Bearer ${adminToken}`);
      } finally {
        stub.closeAllConnections?.();
        await new Promise((resolve) => stub.close(resolve));
      }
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
        .send({ toStatus: 'InProgress', note: null })
        .expect(200);

      expect(response.body.from_status).toBe('Assigned');
      expect(response.body.to_status).toBe('InProgress');
      expect(response).toSatisfyApiSpec();
    });

    it('404 — malformed report id on status returns 404 instead of a database error', async () => {
      const response = await request(app)
        .post('/workflow/reports/not-a-uuid/status')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ toStatus: 'Assigned' })
        .expect(404);

      expect(response.body.error.code).toBe('NOT_FOUND');
    });

    it('422 — rejects an unknown toStatus enum value', async () => {
      const reportId = uuidv4();
      await pg.pool.query(
        `INSERT INTO report_cache (report_id, citizen_id, category, status)
         VALUES ($1, $2, 'Roads', 'Submitted')
         ON CONFLICT (report_id) DO NOTHING`,
        [reportId, uuidv4()]
      );

      const response = await request(app)
        .post(`/workflow/reports/${reportId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ toStatus: 'BogusStatus' })
        .expect(422);

      expect(response.body.error.code).toBe('VALIDATION_ERROR');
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

    it('200 — allows an active officer in the same department but not the assignee', async () => {
      const reportId = uuidv4();
      const citizenId = uuidv4();
      const otherOfficerId = uuidv4();

      await pg.pool.query(
        `INSERT INTO officers (user_id, department_id, is_active)
         VALUES ($1, $2, TRUE)
         ON CONFLICT (user_id) DO NOTHING`,
        [otherOfficerId, deptId]
      );
      await pg.pool.query(
        `INSERT INTO report_cache (report_id, citizen_id, category, status)
         VALUES ($1, $2, 'Roads', 'Assigned')`,
        [reportId, citizenId]
      );
      await pg.pool.query(
        `INSERT INTO assignments (report_id, department_id, officer_id, assigned_by, is_current)
         VALUES ($1, $2, $3, $4, TRUE)`,
        [reportId, deptId, otherOfficerId, adminUserId]
      );

      const response = await request(app)
        .post(`/workflow/reports/${reportId}/status`)
        .set('Authorization', `Bearer ${officerToken}`)
        .send({ toStatus: 'InProgress' })
        .expect(200);

      expect(response.body.to_status).toBe('InProgress');
      expect(response).toSatisfyApiSpec();
    });

    it('403 — uses local officers table, not the JWT departmentId claim', async () => {
      const reportId = uuidv4();
      const userId = uuidv4();
      const noOfficerRowToken = testKeys.signToken({
        sub: userId,
        role: 'officer',
        departmentId: deptId,
      });

      await pg.pool.query(
        `INSERT INTO report_cache (report_id, citizen_id, category, status)
         VALUES ($1, $2, 'Roads', 'Assigned')`,
        [reportId, uuidv4()]
      );
      await pg.pool.query(
        `INSERT INTO assignments (report_id, department_id, officer_id, assigned_by, is_current)
         VALUES ($1, $2, NULL, $3, TRUE)`,
        [reportId, deptId, adminUserId]
      );

      const response = await request(app)
        .post(`/workflow/reports/${reportId}/status`)
        .set('Authorization', `Bearer ${noOfficerRowToken}`)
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
      expect(envelope.data.citizenId).toBe(citizenId);
      expect(envelope.data.fromStatus).toBe('InProgress');
      expect(envelope.data.toStatus).toBe('Assigned');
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

    it("404 — when citizen tries to access another citizen's report", async () => {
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

    it('404 — malformed report id on history returns 404 instead of a database error', async () => {
      const response = await request(app)
        .get('/workflow/reports/not-a-uuid/history')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(404);

      expect(response.body.error.code).toBe('NOT_FOUND');
    });

    it('200 — officer can access history for any report', async () => {
      const reportId = uuidv4();
      const citizenId = uuidv4();

      await pg.pool.query(
        `INSERT INTO report_cache (report_id, citizen_id, category, status)
         VALUES ($1, $2, 'Roads', 'Assigned')`,
        [reportId, citizenId]
      );
      await pg.pool.query(
        `INSERT INTO status_history (report_id, from_status, to_status, changed_by)
         VALUES ($1, 'Submitted', 'Assigned', $2)`,
        [reportId, adminUserId]
      );

      const response = await request(app)
        .get(`/workflow/reports/${reportId}/history`)
        .set('Authorization', `Bearer ${officerToken}`)
        .expect(200);

      expect(response.body.history).toHaveLength(1);
      expect(response.body.history[0].to_status).toBe('Assigned');
      expect(response).toSatisfyApiSpec();
    });

    it('401 — without token', async () => {
      const response = await request(app).get(`/workflow/reports/${uuidv4()}/history`).expect(401);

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

    it('officer with no local officers row sees only personally assigned reports', async () => {
      const userId = uuidv4();
      const token = testKeys.signToken({ sub: userId, role: 'officer', departmentId: deptId });
      const ownReportId = uuidv4();
      const deptReportId = uuidv4();

      for (const reportId of [ownReportId, deptReportId]) {
        await pg.pool.query(
          `INSERT INTO report_cache (report_id, citizen_id, category, status)
           VALUES ($1, $2, 'Roads', 'Assigned')`,
          [reportId, uuidv4()]
        );
      }
      await pg.pool.query(
        `INSERT INTO assignments (report_id, department_id, officer_id, assigned_by, is_current)
         VALUES ($1, $2, $3, $4, TRUE),
                ($5, $2, NULL, $4, TRUE)`,
        [ownReportId, deptId, userId, adminUserId, deptReportId]
      );

      const response = await request(app)
        .get('/workflow/queue')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      const ids = response.body.queue.map((r) => r.report_id);
      expect(ids).toContain(ownReportId);
      expect(ids).not.toContain(deptReportId);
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

  describe('OpenAPI docs', () => {
    it('serves Swagger UI at /docs/', async () => {
      const response = await request(app).get('/docs/').expect(200);
      expect(response.text).toMatch(/swagger-ui/i);
    });
  });
});
