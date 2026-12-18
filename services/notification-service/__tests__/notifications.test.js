'use strict';

/**
 * Feature: civic-link
 *
 * Property 7:  Every consumed report/user event creates ≥1 notification for each intended recipient.
 * Property 4:  Delivering the same event N times leaves the same DB rows as once (idempotency via processOnce).
 *
 * Additional tests:
 *  - viaAssignment=true suppression
 *  - Missing-contact: row stays pending, becomes sent after contact + retry
 *  - SMTP failure: 3 attempts → email_status='failed'
 *  - Supertest REST: 401 unauthenticated, 200 authenticated, 404 wrong user
 */

const path = require('path');
const { randomUUID: uuidv4 } = require('crypto');
const fc = require('fast-check');
const supertest = require('supertest');

const { startPostgres } = require('@civic-link/service-kit/test-utils');
const { runMigrations } = require('@civic-link/service-kit');
const { makeTestKeys } = require('@civic-link/auth-middleware/test-utils');
const { createAuth } = require('@civic-link/auth-middleware');

const {
  handleReportSubmitted,
  handleReportAssigned,
  handleReportStatusChanged,
  retryPendingEmails,
} = require('../src/services/notification.service');
const { handleUserRegistered } = require('../src/services/userContact.service');
const { createApp } = require('../src/app');

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeEnvelope(eventType, data, occurredAt, eventId) {
  return {
    eventId: eventId || uuidv4(),
    eventType,
    version: 1,
    occurredAt: occurredAt || new Date().toISOString(),
    producer: 'test',
    data,
  };
}

/** Transporter that always succeeds */
const successTransporter = { sendMail: async () => ({ messageId: 'ok' }) };

/** Transporter that always fails */
const failTransporter = {
  sendMail: async () => {
    throw new Error('SMTP unavailable');
  },
};

/** Seed a user_contacts row directly (bypasses the event layer) */
async function seedContact(pool, { userId, email, fullName, role, departmentId, isActive }) {
  await pool.query(
    `INSERT INTO user_contacts (user_id, email, full_name, role, department_id, is_active, event_at)
     VALUES ($1, $2, $3, $4, $5, $6, NOW())
     ON CONFLICT (user_id) DO UPDATE
       SET email = EXCLUDED.email, full_name = EXCLUDED.full_name,
           role = EXCLUDED.role, department_id = EXCLUDED.department_id,
           is_active = EXCLUDED.is_active, event_at = EXCLUDED.event_at`,
    [userId, email, fullName || null, role, departmentId || null, isActive !== false]
  );
}

/** Wait for setImmediate-scheduled delivery callbacks to run */
function flushImmediate() {
  return new Promise((resolve) => setImmediate(resolve));
}

/** Wait up to `ms` milliseconds, polling the given async condition */
async function waitFor(condition, ms = 15000, interval = 300) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (await condition()) return;
    await new Promise((r) => setTimeout(r, interval));
  }
  throw new Error('waitFor timed out');
}

// ---------------------------------------------------------------------------
// Suite
// ---------------------------------------------------------------------------

describe('notification-service – report consumers, delivery, and API', () => {
  let pg;

  beforeAll(async () => {
    pg = await startPostgres({ postgis: false });
    const migrationsDir = path.join(__dirname, '../src/migrations');
    await runMigrations(pg.pool, migrationsDir);
  }, 90_000);

  afterAll(async () => {
    if (pg) await pg.stop();
  });

  // Helper: clean slate between property test iterations
  async function cleanUser(pool, userId, eventIds = []) {
    await pool.query('DELETE FROM user_contacts WHERE user_id = $1', [userId]);
    await pool.query('DELETE FROM notifications WHERE recipient_user_id = $1', [userId]);
    if (eventIds.length) {
      await pool.query('DELETE FROM processed_events WHERE event_id = ANY($1::text[])', [eventIds]);
    }
  }

  // =========================================================================
  // Property 7 — every consumed event creates ≥1 notification per recipient
  // Validates: Requirements 16.1–16.4, 16.5
  // =========================================================================

  describe('Feature: civic-link, Property 7: Notification creation per event (fast-check, ≥100 runs)', () => {
    /**
     * Validates: Requirements 16.1, 16.2, 16.3, 16.4, 16.5
     */
    it('report.submitted creates ≥1 notification for the citizen', async () => {
      await fc.assert(
        fc.asyncProperty(
          fc.record({
            citizenId: fc.uuid(),
            reportId: fc.uuid(),
            title: fc.string({ minLength: 1, maxLength: 20 }),
            category: fc.constantFrom('Roads', 'Water', 'Waste', 'Electricity', 'Drainage'),
          }),
          async ({ citizenId, reportId, title, category }) => {
            const envelope = makeEnvelope('report.submitted', {
              reportId,
              citizenId,
              title,
              category,
              latitude: 0,
              longitude: 0,
              createdAt: new Date().toISOString(),
            });

            await handleReportSubmitted({
              pool: pg.pool,
              envelope,
              transporter: successTransporter,
            });

            const { rows } = await pg.pool.query(
              `SELECT id FROM notifications WHERE recipient_user_id = $1 AND type = 'report.submitted'`,
              [citizenId]
            );
            expect(rows.length).toBeGreaterThanOrEqual(1);

            // cleanup
            await cleanUser(pg.pool, citizenId, [envelope.eventId]);
          }
        ),
        { numRuns: 100 }
      );
    }, 300_000);

    it('report.assigned (with officerId) creates ≥1 notification each for citizen and officer', async () => {
      await fc.assert(
        fc.asyncProperty(
          fc.record({
            citizenId: fc.uuid(),
            officerId: fc.uuid(),
            reportId: fc.uuid(),
            departmentId: fc.uuid(),
          }),
          async ({ citizenId, officerId, reportId, departmentId }) => {
            const envelope = makeEnvelope('report.assigned', {
              reportId,
              citizenId,
              departmentId,
              departmentName: 'Roads',
              officerId,
              assignedBy: uuidv4(),
            });

            await handleReportAssigned({
              pool: pg.pool,
              envelope,
              transporter: successTransporter,
            });

            const { rows: citizenRows } = await pg.pool.query(
              `SELECT id FROM notifications WHERE recipient_user_id = $1 AND type = 'report.assigned'`,
              [citizenId]
            );
            const { rows: officerRows } = await pg.pool.query(
              `SELECT id FROM notifications WHERE recipient_user_id = $1 AND type = 'report.assigned'`,
              [officerId]
            );

            expect(citizenRows.length).toBeGreaterThanOrEqual(1);
            expect(officerRows.length).toBeGreaterThanOrEqual(1);

            // cleanup
            await cleanUser(pg.pool, citizenId, [envelope.eventId]);
            await cleanUser(pg.pool, officerId, []);
          }
        ),
        { numRuns: 100 }
      );
    }, 300_000);

    it('report.assigned (no officerId) creates ≥1 notification for citizen and all active dept officers', async () => {
      await fc.assert(
        fc.asyncProperty(
          fc.record({
            citizenId: fc.uuid(),
            reportId: fc.uuid(),
            departmentId: fc.uuid(),
            numOfficers: fc.integer({ min: 1, max: 3 }),
          }),
          async ({ citizenId, reportId, departmentId, numOfficers }) => {
            // Seed officers in this department
            const officerIds = [];
            for (let i = 0; i < numOfficers; i++) {
              const oid = uuidv4();
              officerIds.push(oid);
              await seedContact(pg.pool, {
                userId: oid,
                email: `officer${i}@test.com`,
                fullName: `Officer ${i}`,
                role: 'officer',
                departmentId,
                isActive: true,
              });
            }

            const envelope = makeEnvelope('report.assigned', {
              reportId,
              citizenId,
              departmentId,
              departmentName: 'Water',
              officerId: null,
              assignedBy: uuidv4(),
            });

            await handleReportAssigned({
              pool: pg.pool,
              envelope,
              transporter: successTransporter,
            });

            const { rows: citizenRows } = await pg.pool.query(
              `SELECT id FROM notifications WHERE recipient_user_id = $1 AND type = 'report.assigned'`,
              [citizenId]
            );
            expect(citizenRows.length).toBeGreaterThanOrEqual(1);

            for (const oid of officerIds) {
              const { rows: oRows } = await pg.pool.query(
                `SELECT id FROM notifications WHERE recipient_user_id = $1 AND type = 'report.assigned'`,
                [oid]
              );
              expect(oRows.length).toBeGreaterThanOrEqual(1);
            }

            // cleanup
            await cleanUser(pg.pool, citizenId, [envelope.eventId]);
            for (const oid of officerIds) {
              await cleanUser(pg.pool, oid, []);
            }
          }
        ),
        { numRuns: 100 }
      );
    }, 300_000);

    it('report.status_changed (viaAssignment=false) creates ≥1 notification for the citizen', async () => {
      await fc.assert(
        fc.asyncProperty(
          fc.record({
            citizenId: fc.uuid(),
            reportId: fc.uuid(),
            fromStatus: fc.constantFrom('Submitted', 'Assigned', 'InProgress'),
            toStatus: fc.constantFrom('Assigned', 'InProgress', 'Resolved', 'Rejected'),
          }),
          async ({ citizenId, reportId, fromStatus, toStatus }) => {
            const envelope = makeEnvelope('report.status_changed', {
              reportId,
              citizenId,
              fromStatus,
              toStatus,
              changedBy: uuidv4(),
              note: null,
              viaAssignment: false,
            });

            await handleReportStatusChanged({
              pool: pg.pool,
              envelope,
              transporter: successTransporter,
            });

            const { rows } = await pg.pool.query(
              `SELECT id FROM notifications WHERE recipient_user_id = $1 AND type = 'report.status_changed'`,
              [citizenId]
            );
            expect(rows.length).toBeGreaterThanOrEqual(1);

            // cleanup
            await cleanUser(pg.pool, citizenId, [envelope.eventId]);
          }
        ),
        { numRuns: 100 }
      );
    }, 300_000);

    it('user.registered creates ≥1 notification for the user', async () => {
      await fc.assert(
        fc.asyncProperty(
          fc.record({
            userId: fc.uuid(),
            email: fc.emailAddress(),
            role: fc.constantFrom('citizen', 'officer', 'admin'),
          }),
          async ({ userId, email, role }) => {
            const envelope = makeEnvelope('user.registered', {
              userId,
              email,
              fullName: 'Test User',
              role,
              departmentId: null,
            });

            await handleUserRegistered({
              pool: pg.pool,
              envelope,
              transporter: successTransporter,
            });

            const { rows } = await pg.pool.query(
              `SELECT id FROM notifications WHERE recipient_user_id = $1 AND type = 'user.registered'`,
              [userId]
            );
            expect(rows.length).toBeGreaterThanOrEqual(1);

            // cleanup
            await cleanUser(pg.pool, userId, [envelope.eventId]);
          }
        ),
        { numRuns: 100 }
      );
    }, 300_000);
  });

  // =========================================================================
  // Property 4 — idempotency at service level
  // Validates: Requirements 16.7
  // =========================================================================

  describe('Feature: civic-link, Property 4: Event idempotency (fast-check, ≥100 runs)', () => {
    /**
     * Validates: Requirements 16.7
     */
    it('consuming the same report.submitted event N times leaves same rows as once', async () => {
      await fc.assert(
        fc.asyncProperty(
          fc.integer({ min: 2, max: 5 }),
          fc.uuid(), // citizenId
          fc.uuid(), // reportId
          async (n, citizenId, reportId) => {
            const envelope = makeEnvelope('report.submitted', {
              reportId,
              citizenId,
              title: 'Idempotency test',
              category: 'Roads',
              latitude: 0,
              longitude: 0,
              createdAt: new Date().toISOString(),
            });

            // Send the same event n times
            for (let i = 0; i < n; i++) {
              await handleReportSubmitted({
                pool: pg.pool,
                envelope,
                transporter: successTransporter,
              });
            }

            // Exactly 1 notification row
            const { rows } = await pg.pool.query(
              `SELECT id FROM notifications WHERE recipient_user_id = $1 AND event_id = $2`,
              [citizenId, envelope.eventId]
            );
            expect(rows.length).toBe(1);

            // Exactly 1 processed_events row
            const { rows: pe } = await pg.pool.query(
              `SELECT event_id FROM processed_events WHERE event_id = $1`,
              [envelope.eventId]
            );
            expect(pe.length).toBe(1);

            // cleanup
            await cleanUser(pg.pool, citizenId, [envelope.eventId]);
          }
        ),
        { numRuns: 100 }
      );
    }, 300_000);

    it('consuming the same report.assigned event N times leaves same rows as once', async () => {
      await fc.assert(
        fc.asyncProperty(
          fc.integer({ min: 2, max: 5 }),
          fc.uuid(),
          fc.uuid(),
          fc.uuid(),
          async (n, citizenId, officerId, reportId) => {
            const envelope = makeEnvelope('report.assigned', {
              reportId,
              citizenId,
              departmentId: uuidv4(),
              departmentName: 'Waste',
              officerId,
              assignedBy: uuidv4(),
            });

            for (let i = 0; i < n; i++) {
              await handleReportAssigned({
                pool: pg.pool,
                envelope,
                transporter: successTransporter,
              });
            }

            // Citizen notification: exactly 1
            const { rows: cRows } = await pg.pool.query(
              `SELECT id FROM notifications WHERE recipient_user_id = $1 AND event_id = $2`,
              [citizenId, envelope.eventId]
            );
            expect(cRows.length).toBe(1);

            // Officer notification: exactly 1
            const { rows: oRows } = await pg.pool.query(
              `SELECT id FROM notifications WHERE recipient_user_id = $1 AND event_id = $2`,
              [officerId, `${envelope.eventId}:officer:${officerId}`]
            );
            expect(oRows.length).toBe(1);

            // cleanup
            await cleanUser(pg.pool, citizenId, [envelope.eventId]);
            await cleanUser(pg.pool, officerId, []);
          }
        ),
        { numRuns: 100 }
      );
    }, 300_000);
  });

  // =========================================================================
  // status_changed citizenId resolution
  // =========================================================================

  describe('report.status_changed citizenId resolution', () => {
    it('uses citizenId from the payload without needing report_citizen_map', async () => {
      const citizenId = uuidv4();
      const reportId = uuidv4();

      const { rows: existingMap } = await pg.pool.query(
        'SELECT 1 FROM report_citizen_map WHERE report_id = $1',
        [reportId]
      );
      expect(existingMap).toHaveLength(0);

      const envelope = makeEnvelope('report.status_changed', {
        reportId,
        citizenId,
        fromStatus: 'Assigned',
        toStatus: 'InProgress',
        changedBy: uuidv4(),
        note: null,
        viaAssignment: false,
      });

      const outcome = await handleReportStatusChanged({
        pool: pg.pool,
        envelope,
        transporter: successTransporter,
      });
      expect(outcome.result).toBe('processed');

      const { rows } = await pg.pool.query(
        `SELECT id FROM notifications WHERE recipient_user_id = $1 AND event_id = $2`,
        [citizenId, envelope.eventId]
      );
      expect(rows).toHaveLength(1);
      await cleanUser(pg.pool, citizenId, [envelope.eventId]);
    });

    it('falls back to legacy report_citizen_map when payload has no citizenId', async () => {
      const citizenId = uuidv4();
      const reportId = uuidv4();

      await pg.pool.query(
        `INSERT INTO report_citizen_map (report_id, citizen_id) VALUES ($1, $2)`,
        [reportId, citizenId]
      );

      const envelope = makeEnvelope('report.status_changed', {
        reportId,
        fromStatus: 'Assigned',
        toStatus: 'InProgress',
        changedBy: uuidv4(),
        note: null,
        viaAssignment: false,
      });

      const outcome = await handleReportStatusChanged({
        pool: pg.pool,
        envelope,
        transporter: successTransporter,
      });
      expect(outcome.result).toBe('processed');

      const { rows } = await pg.pool.query(
        `SELECT id FROM notifications WHERE recipient_user_id = $1 AND event_id = $2`,
        [citizenId, envelope.eventId]
      );
      expect(rows).toHaveLength(1);

      await cleanUser(pg.pool, citizenId, [envelope.eventId]);
      await pg.pool.query('DELETE FROM report_citizen_map WHERE report_id = $1', [reportId]);
    });

    it('throws and rolls back processed_events when neither payload nor map has citizenId', async () => {
      const citizenId = uuidv4();
      const reportId = uuidv4();

      const envelope = makeEnvelope('report.status_changed', {
        reportId,
        fromStatus: 'Assigned',
        toStatus: 'InProgress',
        changedBy: uuidv4(),
        note: null,
        viaAssignment: false,
      });

      await expect(
        handleReportStatusChanged({
          pool: pg.pool,
          envelope,
          transporter: successTransporter,
        })
      ).rejects.toThrow(/citizenId unavailable/);

      const { rows: processed } = await pg.pool.query(
        'SELECT event_id FROM processed_events WHERE event_id = $1',
        [envelope.eventId]
      );
      expect(processed).toHaveLength(0);

      // Once the mapping is available, redelivery of the same event succeeds.
      await pg.pool.query(
        `INSERT INTO report_citizen_map (report_id, citizen_id) VALUES ($1, $2)`,
        [reportId, citizenId]
      );
      const retried = await handleReportStatusChanged({
        pool: pg.pool,
        envelope,
        transporter: successTransporter,
      });
      expect(retried.result).toBe('processed');

      const { rows: notifications } = await pg.pool.query(
        `SELECT id FROM notifications WHERE recipient_user_id = $1 AND event_id = $2`,
        [citizenId, envelope.eventId]
      );
      expect(notifications).toHaveLength(1);

      await cleanUser(pg.pool, citizenId, [envelope.eventId]);
      await pg.pool.query('DELETE FROM report_citizen_map WHERE report_id = $1', [reportId]);
    });
  });

  // =========================================================================
  // viaAssignment=true suppression test
  // Validates: Requirements 16.4a
  // =========================================================================

  describe('viaAssignment=true suppression', () => {
    it('creates zero citizen notifications when viaAssignment=true', async () => {
      const citizenId = uuidv4();
      const reportId = uuidv4();

      // Seed the report_citizen_map
      await pg.pool.query(
        `INSERT INTO report_citizen_map (report_id, citizen_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
        [reportId, citizenId]
      );

      const envelope = makeEnvelope('report.status_changed', {
        reportId,
        fromStatus: 'Submitted',
        toStatus: 'Assigned',
        changedBy: uuidv4(),
        note: null,
        viaAssignment: true,
      });

      const outcome = await handleReportStatusChanged({
        pool: pg.pool,
        envelope,
        transporter: successTransporter,
      });

      expect(outcome.skipped).toBe(true);

      const { rows } = await pg.pool.query(
        `SELECT id FROM notifications WHERE recipient_user_id = $1 AND type = 'report.status_changed'`,
        [citizenId]
      );
      expect(rows.length).toBe(0);

      await cleanUser(pg.pool, citizenId, [envelope.eventId]);
      await pg.pool.query('DELETE FROM report_citizen_map WHERE report_id = $1', [reportId]);
    });

    it('suppresses citizen notification regardless of delivery order relative to report.assigned', async () => {
      const citizenId = uuidv4();
      const officerId = uuidv4();
      const reportId = uuidv4();
      const departmentId = uuidv4();

      // Seed the report_citizen_map so both handlers can find citizenId
      await pg.pool.query(
        `INSERT INTO report_citizen_map (report_id, citizen_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
        [reportId, citizenId]
      );

      // report.status_changed arrives BEFORE report.assigned
      const statusEnvelope = makeEnvelope('report.status_changed', {
        reportId,
        fromStatus: 'Submitted',
        toStatus: 'Assigned',
        changedBy: uuidv4(),
        note: null,
        viaAssignment: true,
      });

      const assignedEnvelope = makeEnvelope('report.assigned', {
        reportId,
        citizenId,
        departmentId,
        departmentName: 'Electricity',
        officerId,
        assignedBy: uuidv4(),
      });

      await handleReportStatusChanged({
        pool: pg.pool,
        envelope: statusEnvelope,
        transporter: successTransporter,
      });
      await handleReportAssigned({
        pool: pg.pool,
        envelope: assignedEnvelope,
        transporter: successTransporter,
      });

      // citizen should have exactly 0 status_changed notifications
      const { rows: scRows } = await pg.pool.query(
        `SELECT id FROM notifications WHERE recipient_user_id = $1 AND type = 'report.status_changed'`,
        [citizenId]
      );
      expect(scRows.length).toBe(0);

      // but exactly 1 report.assigned notification
      const { rows: assignedRows } = await pg.pool.query(
        `SELECT id FROM notifications WHERE recipient_user_id = $1 AND type = 'report.assigned'`,
        [citizenId]
      );
      expect(assignedRows.length).toBe(1);

      // cleanup
      await cleanUser(pg.pool, citizenId, [statusEnvelope.eventId, assignedEnvelope.eventId]);
      await cleanUser(pg.pool, officerId, []);
      await pg.pool.query('DELETE FROM report_citizen_map WHERE report_id = $1', [reportId]);
    });
  });

  // =========================================================================
  // Missing-contact test
  // Validates: Requirements 16.8, 16.9
  // =========================================================================

  describe('Missing-contact handling', () => {
    it('stays pending when contact is absent; becomes sent after contact + retry job', async () => {
      const citizenId = uuidv4();
      const reportId = uuidv4();

      const envelope = makeEnvelope('report.submitted', {
        reportId,
        citizenId,
        title: 'Missing contact report',
        category: 'Roads',
        latitude: 0,
        longitude: 0,
        createdAt: new Date().toISOString(),
      });

      // No contact seeded — deliver with success transporter
      await handleReportSubmitted({
        pool: pg.pool,
        envelope,
        transporter: successTransporter,
      });
      // Wait briefly for setImmediate to fire (delivery attempt logs "no contact")
      await flushImmediate();
      await new Promise((r) => setTimeout(r, 50));

      // Check notification stays pending
      const { rows: pendingRows } = await pg.pool.query(
        `SELECT email_status FROM notifications WHERE recipient_user_id = $1`,
        [citizenId]
      );
      expect(pendingRows.length).toBe(1);
      expect(pendingRows[0].email_status).toBe('pending');

      // Now seed the contact
      await seedContact(pg.pool, {
        userId: citizenId,
        email: 'citizen@example.com',
        fullName: 'Jane Contact',
        role: 'citizen',
        departmentId: null,
        isActive: true,
      });

      // Force retry (bypass the 30-second time guard by directly calling the retry function
      // after manually updating created_at to be old enough)
      await pg.pool.query(
        `UPDATE notifications SET created_at = NOW() - INTERVAL '60 seconds'
         WHERE recipient_user_id = $1`,
        [citizenId]
      );

      await retryPendingEmails(pg.pool, successTransporter, 10);

      const { rows: sentRows } = await pg.pool.query(
        `SELECT email_status FROM notifications WHERE recipient_user_id = $1`,
        [citizenId]
      );
      expect(sentRows[0].email_status).toBe('sent');

      // cleanup
      await cleanUser(pg.pool, citizenId, [envelope.eventId]);
    });

    it('retry job performs exactly one send attempt per row and increments email_attempts by 1', async () => {
      const citizenId = uuidv4();
      const email = `single-attempt-${citizenId}@example.com`;
      await seedContact(pg.pool, {
        userId: citizenId,
        email,
        fullName: 'Retry Row User',
        role: 'citizen',
        departmentId: null,
        isActive: true,
      });

      const { rows: inserted } = await pg.pool.query(
        `INSERT INTO notifications
           (recipient_user_id, type, title, body, email_status, email_attempts, created_at)
         VALUES ($1, 'test', 'Retry Row', 'Body', 'failed', 0, NOW() - INTERVAL '60 seconds')
         RETURNING id`,
        [citizenId]
      );
      const notificationId = inserted[0].id;

      let attemptsForRow = 0;
      const trackingFailTransporter = {
        sendMail: async (mailOptions) => {
          if (mailOptions.to === email) attemptsForRow += 1;
          throw new Error('SMTP unavailable');
        },
      };

      await retryPendingEmails(pg.pool, trackingFailTransporter, 100);

      expect(attemptsForRow).toBe(1);
      const { rows: afterRows } = await pg.pool.query(
        'SELECT email_status, email_attempts FROM notifications WHERE id = $1',
        [notificationId]
      );
      expect(afterRows[0].email_status).toBe('failed');
      expect(afterRows[0].email_attempts).toBe(1);

      await cleanUser(pg.pool, citizenId, []);
    });
  });

  // =========================================================================
  // SMTP failure test
  // Validates: Requirements 16.9
  // =========================================================================

  describe('SMTP failure handling', () => {
    it('sets email_status=failed and email_attempts=3 after transporter always fails', async () => {
      const citizenId = uuidv4();
      const reportId = uuidv4();

      // Seed contact so delivery is attempted
      await seedContact(pg.pool, {
        userId: citizenId,
        email: 'fail@example.com',
        fullName: 'Fail User',
        role: 'citizen',
        departmentId: null,
        isActive: true,
      });

      const envelope = makeEnvelope('report.submitted', {
        reportId,
        citizenId,
        title: 'SMTP failure report',
        category: 'Water',
        latitude: 0,
        longitude: 0,
        createdAt: new Date().toISOString(),
      });

      await handleReportSubmitted({
        pool: pg.pool,
        envelope,
        transporter: failTransporter,
      });

      // Wait for all 3 retry attempts (up to 15s)
      await waitFor(async () => {
        const { rows } = await pg.pool.query(
          `SELECT email_status FROM notifications WHERE recipient_user_id = $1`,
          [citizenId]
        );
        return rows.length > 0 && rows[0].email_status !== 'pending';
      }, 15000);

      const { rows } = await pg.pool.query(
        `SELECT email_status, email_attempts FROM notifications WHERE recipient_user_id = $1`,
        [citizenId]
      );
      expect(rows.length).toBe(1);
      expect(rows[0].email_status).toBe('failed');
      expect(rows[0].email_attempts).toBe(3);

      // cleanup
      await cleanUser(pg.pool, citizenId, [envelope.eventId]);
    });
  });

  // =========================================================================
  // Supertest REST tests
  // Validates: Requirements 17.1–17.4
  // =========================================================================

  describe('REST API', () => {
    let app;
    let testKeys;
    let auth;

    beforeAll(() => {
      testKeys = makeTestKeys();
      auth = createAuth({ getKey: testKeys.getKey });
      app = createApp({ pool: pg.pool, auth, config: {} });
    });

    function tokenFor(userId, role = 'citizen') {
      return testKeys.signToken({ sub: userId, role, departmentId: null }, { expiresIn: '1h' });
    }

    // ── GET /notifications ────────────────────────────────────────────────

    describe('GET /notifications', () => {
      it('returns 401 without a token', async () => {
        const res = await supertest(app).get('/notifications');
        expect(res.status).toBe(401);
      });

      it('returns 200 and an array for an authenticated user', async () => {
        const userId = uuidv4();
        const token = tokenFor(userId);

        const res = await supertest(app)
          .get('/notifications')
          .set('Authorization', `Bearer ${token}`);

        expect(res.status).toBe(200);
        expect(res.body).toHaveProperty('notifications');
        expect(Array.isArray(res.body.notifications)).toBe(true);
      });

      it('returns 422 for non-positive page', async () => {
        const token = tokenFor(uuidv4());
        const res = await supertest(app)
          .get('/notifications?page=0')
          .set('Authorization', `Bearer ${token}`);

        expect(res.status).toBe(422);
        expect(res.body.error.code).toBe('VALIDATION_ERROR');
      });

      it('returns 422 for non-numeric limit', async () => {
        const token = tokenFor(uuidv4());
        const res = await supertest(app)
          .get('/notifications?limit=abc')
          .set('Authorization', `Bearer ${token}`);

        expect(res.status).toBe(422);
        expect(res.body.error.code).toBe('VALIDATION_ERROR');
      });

      it('returns 422 when limit exceeds 100', async () => {
        const token = tokenFor(uuidv4());
        const res = await supertest(app)
          .get('/notifications?limit=101')
          .set('Authorization', `Bearer ${token}`);

        expect(res.status).toBe(422);
        expect(res.body.error.code).toBe('VALIDATION_ERROR');
      });
    });

    // ── GET /notifications/unread-count ──────────────────────────────────

    describe('GET /notifications/unread-count', () => {
      it('returns 401 without a token', async () => {
        const res = await supertest(app).get('/notifications/unread-count');
        expect(res.status).toBe(401);
      });

      it('returns 200 and { count } for an authenticated user', async () => {
        const userId = uuidv4();
        const token = tokenFor(userId);

        const res = await supertest(app)
          .get('/notifications/unread-count')
          .set('Authorization', `Bearer ${token}`);

        expect(res.status).toBe(200);
        expect(res.body).toHaveProperty('count');
        expect(typeof res.body.count).toBe('number');
      });
    });

    // ── PATCH /notifications/:id/read ─────────────────────────────────────

    describe('PATCH /notifications/:id/read', () => {
      it('returns 401 without a token', async () => {
        const res = await supertest(app).patch(`/notifications/${uuidv4()}/read`);
        expect(res.status).toBe(401);
      });

      it('returns 200 when marking own notification as read', async () => {
        const userId = uuidv4();
        const token = tokenFor(userId);

        // Insert a notification directly
        const { rows } = await pg.pool.query(
          `INSERT INTO notifications (recipient_user_id, type, title, body)
           VALUES ($1, 'test', 'Test', 'Body')
           RETURNING id`,
          [userId]
        );
        const notifId = rows[0].id;

        const res = await supertest(app)
          .patch(`/notifications/${notifId}/read`)
          .set('Authorization', `Bearer ${token}`);

        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
      });

      it("returns 404 when marking another user's notification", async () => {
        const ownerUserId = uuidv4();
        const attackerUserId = uuidv4();
        const attackerToken = tokenFor(attackerUserId);

        // Insert notification belonging to ownerUserId
        const { rows } = await pg.pool.query(
          `INSERT INTO notifications (recipient_user_id, type, title, body)
           VALUES ($1, 'test', 'Test', 'Body')
           RETURNING id`,
          [ownerUserId]
        );
        const notifId = rows[0].id;

        const res = await supertest(app)
          .patch(`/notifications/${notifId}/read`)
          .set('Authorization', `Bearer ${attackerToken}`);

        expect(res.status).toBe(404);
      });

      it('returns 422 for a malformed notification id instead of a database error', async () => {
        const token = tokenFor(uuidv4());
        const res = await supertest(app)
          .patch('/notifications/not-a-uuid/read')
          .set('Authorization', `Bearer ${token}`);

        expect(res.status).toBe(422);
        expect(res.body.error.code).toBe('VALIDATION_ERROR');
      });
    });
  });
});
