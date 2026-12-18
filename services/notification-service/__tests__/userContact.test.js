'use strict';

/**
 * Feature: civic-link, Property 11: User contact data currency
 *
 * After any ordering and duplication of user.updated events, the user_contacts
 * row shall reflect the newest occurredAt, including is_active.
 *
 * Validates: Requirements 16.6
 */

const path = require('path');
const { randomUUID: uuidv4 } = require('crypto');
const fc = require('fast-check');
const { startPostgres } = require('@civic-link/service-kit/test-utils');
const { runMigrations } = require('@civic-link/service-kit');
const { handleUserRegistered, handleUserUpdated } = require('../src/services/userContact.service');

/** Build a minimal event envelope with an explicit eventId */
function makeEnvelope(eventType, data, occurredAt, eventId) {
  return {
    eventId: eventId || uuidv4(),
    eventType,
    version: 1,
    occurredAt: occurredAt || new Date().toISOString(),
    producer: 'auth-service',
    data,
  };
}

const mockTransporter = { sendMail: async () => ({ messageId: 'test-id' }) };

describe('User contact consumers', () => {
  let pg;

  beforeAll(async () => {
    pg = await startPostgres({ postgis: false });
    const migrationsDir = path.join(__dirname, '../src/migrations');
    await runMigrations(pg.pool, migrationsDir);
  }, 60000);

  afterAll(async () => {
    if (pg) await pg.stop();
  });

  // ─── handleUserRegistered ─────────────────────────────────────────────────

  describe('handleUserRegistered', () => {
    it('upserts user_contacts and inserts welcome notification', async () => {
      const userId = uuidv4();
      const envelope = makeEnvelope('user.registered', {
        userId,
        email: 'citizen@test.com',
        fullName: 'Jane Doe',
        role: 'citizen',
        departmentId: null,
      });

      const outcome = await handleUserRegistered({
        pool: pg.pool,
        envelope,
        transporter: mockTransporter,
      });

      expect(outcome.result).toBe('processed');

      // user_contacts row created
      const { rows: contactRows } = await pg.pool.query(
        'SELECT email, full_name, role, is_active FROM user_contacts WHERE user_id = $1',
        [userId]
      );
      expect(contactRows.length).toBe(1);
      expect(contactRows[0].email).toBe('citizen@test.com');
      expect(contactRows[0].full_name).toBe('Jane Doe');
      expect(contactRows[0].role).toBe('citizen');
      expect(contactRows[0].is_active).toBe(true);

      // Welcome notification row inserted
      const { rows: notifRows } = await pg.pool.query(
        `SELECT type, title FROM notifications
         WHERE event_id = $1 AND recipient_user_id = $2`,
        [envelope.eventId, userId]
      );
      expect(notifRows.length).toBe(1);
      expect(notifRows[0].type).toBe('user.registered');
    });

    it('is idempotent — same user.registered twice creates one contact row and one notification', async () => {
      const userId = uuidv4();
      const envelope = makeEnvelope('user.registered', {
        userId,
        email: 'idem@test.com',
        fullName: 'Idempotent User',
        role: 'citizen',
        departmentId: null,
      });

      await handleUserRegistered({ pool: pg.pool, envelope, transporter: mockTransporter });
      const outcome2 = await handleUserRegistered({
        pool: pg.pool,
        envelope,
        transporter: mockTransporter,
      });

      expect(outcome2.result).toBe('duplicate');

      const { rows: contactRows } = await pg.pool.query(
        'SELECT COUNT(*) AS cnt FROM user_contacts WHERE user_id = $1',
        [userId]
      );
      expect(parseInt(contactRows[0].cnt, 10)).toBe(1);
    });

    it('records officer with departmentId', async () => {
      const userId = uuidv4();
      const deptId = uuidv4();
      const envelope = makeEnvelope('user.registered', {
        userId,
        email: 'officer@test.com',
        fullName: 'Officer Alice',
        role: 'officer',
        departmentId: deptId,
      });

      await handleUserRegistered({ pool: pg.pool, envelope, transporter: mockTransporter });

      const { rows } = await pg.pool.query(
        'SELECT department_id, role FROM user_contacts WHERE user_id = $1',
        [userId]
      );
      expect(rows[0].role).toBe('officer');
      expect(rows[0].department_id).toBe(deptId);
    });
  });

  // ─── handleUserUpdated ─────────────────────────────────────────────────────

  describe('handleUserUpdated', () => {
    it('updates user_contacts when event is newer', async () => {
      const userId = uuidv4();
      const deptId = uuidv4();
      const t1 = '2024-01-01T10:00:00.000Z';
      const t2 = '2024-01-01T11:00:00.000Z';

      await handleUserRegistered({
        pool: pg.pool,
        envelope: makeEnvelope(
          'user.registered',
          {
            userId,
            email: 'update@test.com',
            fullName: 'Update User',
            role: 'citizen',
            departmentId: null,
          },
          t1
        ),
        transporter: mockTransporter,
      });

      const updatedEnvelope = makeEnvelope(
        'user.updated',
        {
          userId,
          email: 'updated@test.com',
          fullName: 'Updated User',
          role: 'officer',
          departmentId: deptId,
          isActive: true,
        },
        t2
      );
      const outcome = await handleUserUpdated({ pool: pg.pool, envelope: updatedEnvelope });

      expect(outcome.result).toBe('processed');

      const { rows } = await pg.pool.query(
        'SELECT email, role, department_id, is_active FROM user_contacts WHERE user_id = $1',
        [userId]
      );
      expect(rows[0].email).toBe('updated@test.com');
      expect(rows[0].role).toBe('officer');
      expect(rows[0].department_id).toBe(deptId);
      expect(rows[0].is_active).toBe(true);
    });

    it('does NOT overwrite when event is older (stale)', async () => {
      const userId = uuidv4();
      const t1 = '2024-01-02T10:00:00.000Z'; // newer — registered first (simulates newer data)
      const t2 = '2024-01-01T10:00:00.000Z'; // older — stale update

      await handleUserRegistered({
        pool: pg.pool,
        envelope: makeEnvelope(
          'user.registered',
          {
            userId,
            email: 'fresh@test.com',
            fullName: 'Fresh User',
            role: 'officer',
            departmentId: null,
          },
          t1
        ),
        transporter: mockTransporter,
      });

      const staleEnvelope = makeEnvelope(
        'user.updated',
        {
          userId,
          email: 'stale@test.com',
          fullName: 'Stale User',
          role: 'citizen',
          departmentId: null,
          isActive: false,
        },
        t2
      );
      await handleUserUpdated({ pool: pg.pool, envelope: staleEnvelope });

      const { rows } = await pg.pool.query(
        'SELECT email, role, is_active FROM user_contacts WHERE user_id = $1',
        [userId]
      );
      expect(rows[0].email).toBe('fresh@test.com');
      expect(rows[0].role).toBe('officer');
      expect(rows[0].is_active).toBe(true);
    });

    it('is idempotent — same user.updated event twice causes one update', async () => {
      const userId = uuidv4();
      const t1 = '2024-01-01T09:00:00.000Z';
      const t2 = '2024-01-01T10:00:00.000Z';

      await handleUserRegistered({
        pool: pg.pool,
        envelope: makeEnvelope(
          'user.registered',
          {
            userId,
            email: 'idem2@test.com',
            fullName: 'Idem User',
            role: 'citizen',
            departmentId: null,
          },
          t1
        ),
        transporter: mockTransporter,
      });

      const updatedEnvelope = makeEnvelope(
        'user.updated',
        {
          userId,
          email: 'idem2-new@test.com',
          fullName: 'Idem User',
          role: 'citizen',
          departmentId: null,
          isActive: true,
        },
        t2
      );

      await handleUserUpdated({ pool: pg.pool, envelope: updatedEnvelope });
      const outcome2 = await handleUserUpdated({ pool: pg.pool, envelope: updatedEnvelope });

      expect(outcome2.result).toBe('duplicate');

      const { rows } = await pg.pool.query(
        'SELECT COUNT(*) AS cnt FROM user_contacts WHERE user_id = $1',
        [userId]
      );
      expect(parseInt(rows[0].cnt, 10)).toBe(1);
    });
  });

  // ─── Property 11: User contact data currency ──────────────────────────────

  describe('Feature: civic-link, Property 11: User contact data currency', () => {
    /**
     * Strategy: generate N distinct user.updated events (each with a unique eventId
     * and a unique timestamp). Shuffle them to simulate arbitrary arrival order.
     * Also send one of them twice (duplication). The final row must reflect
     * the values from the event with the latest occurredAt.
     *
     * Validates: Requirements 16.6
     */
    it(
      'holds across 100 fast-check iterations',
      async () => {
        await fc.assert(
          fc.asyncProperty(
            // Arbitrary number of events (2–5) each with distinct timestamps
            fc.integer({ min: 2, max: 5 }).chain((n) => {
              const baseMs = new Date('2024-06-01T00:00:00.000Z').getTime();
              return fc.tuple(
                fc.uuid(), // shared userId
                fc.uniqueArray(
                  fc
                    .integer({ min: 1, max: 10000 })
                    .map((offset) => new Date(baseMs + offset * 60_000).toISOString()),
                  { minLength: n, maxLength: n }
                ),
                fc.array(
                  fc.record({
                    email: fc
                      .hexaString({ minLength: 4, maxLength: 10 })
                      .map((s) => `${s}@example.com`),
                    role: fc.constantFrom('citizen', 'officer', 'admin'),
                    isActive: fc.boolean(),
                  }),
                  { minLength: n, maxLength: n }
                )
              );
            }),
            async ([userId, timestamps, payloads]) => {
              // Build envelopes — each has a stable (unique) eventId per distinct event
              const envelopes = timestamps.map((ts, i) =>
                makeEnvelope(
                  'user.updated',
                  {
                    userId,
                    email: payloads[i].email,
                    fullName: 'Property Test User',
                    role: payloads[i].role,
                    departmentId: null,
                    isActive: payloads[i].isActive,
                  },
                  ts
                )
              );

              // Seed an initial contact so user_contacts has a base row
              const registeredTs = new Date(
                new Date(timestamps.reduce((a, b) => (a < b ? a : b))).getTime() - 120_000
              ).toISOString();
              const registeredEnvelope = makeEnvelope(
                'user.registered',
                {
                  userId,
                  email: 'seed@test.com',
                  fullName: 'Seed User',
                  role: 'citizen',
                  departmentId: null,
                },
                registeredTs
              );
              await handleUserRegistered({
                pool: pg.pool,
                envelope: registeredEnvelope,
                transporter: mockTransporter,
              });

              // Shuffle to simulate arbitrary message arrival order
              const shuffled = [...envelopes].sort(() => Math.random() - 0.5);

              // Send all events once in shuffled order, plus a duplicate of the first
              const allToSend = [...shuffled, shuffled[0]]; // duplicate the first
              for (const env of allToSend) {
                await handleUserUpdated({ pool: pg.pool, envelope: env });
              }

              // Determine expected winner: the envelope with the latest timestamp
              const winner = envelopes.reduce((a, b) => (a.occurredAt > b.occurredAt ? a : b));

              // The winner's timestamp must be > registeredTs for the update to take effect
              const { rows } = await pg.pool.query(
                'SELECT email, role, is_active, event_at FROM user_contacts WHERE user_id = $1',
                [userId]
              );

              expect(rows.length).toBe(1);
              const row = rows[0];

              if (winner.occurredAt > registeredTs) {
                // The row must reflect the winning event
                expect(new Date(row.event_at).toISOString()).toBe(winner.occurredAt);
                expect(row.email).toBe(winner.data.email);
                expect(row.is_active).toBe(winner.data.isActive);
              } else {
                // All updates were older than the registered event — row is unchanged from seed
                expect(row.email).toBe('seed@test.com');
              }

              // Clean up for next fast-check iteration
              await pg.pool.query('DELETE FROM user_contacts WHERE user_id = $1', [userId]);
              await pg.pool.query('DELETE FROM notifications WHERE recipient_user_id = $1', [
                userId,
              ]);
              await pg.pool.query('DELETE FROM processed_events WHERE event_id = ANY($1::text[])', [
                [registeredEnvelope.eventId, ...envelopes.map((e) => e.eventId)],
              ]);
            }
          ),
          { numRuns: 100 }
        );
      },
      300000 // 5 min timeout — 100 iterations × Testcontainers DB
    );
  });
});
