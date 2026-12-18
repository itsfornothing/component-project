'use strict';

const path = require('path');
const { v4: uuidv4 } = require('uuid');
const { startPostgres } = require('@civic-link/service-kit/test-utils');
const { runMigrations } = require('@civic-link/service-kit');
const { handleUserRegistered, handleUserUpdated } = require('../src/services/officer-events.service');

/** Build a minimal event envelope for testing */
function makeEnvelope(eventType, data, occurredAt) {
  return {
    eventId: uuidv4(),
    eventType,
    version: 1,
    occurredAt: occurredAt || new Date().toISOString(),
    producer: 'auth-service',
    data,
  };
}

describe('Officer event consumers', () => {
  let pg;

  beforeAll(async () => {
    pg = await startPostgres({ postgis: false });
    const migrationsDir = path.join(__dirname, '../src/migrations');
    await runMigrations(pg.pool, migrationsDir);
  }, 60000);

  afterAll(async () => {
    if (pg) await pg.stop();
  });

  // ─── user.registered ──────────────────────────────────────────────────────

  describe('handleUserRegistered', () => {
    it('inserts officer row when role is officer', async () => {
      const userId = uuidv4();
      const deptId = uuidv4();
      const envelope = makeEnvelope('user.registered', {
        userId,
        email: 'officer@test.com',
        fullName: 'Test Officer',
        role: 'officer',
        departmentId: deptId,
      });

      const outcome = await handleUserRegistered({ pool: pg.pool, envelope });

      expect(outcome.result).toBe('processed');
      expect(outcome.upserted).toBe(true);

      const { rows } = await pg.pool.query(
        `SELECT user_id, department_id, is_active FROM officers WHERE user_id = $1`,
        [userId]
      );
      expect(rows.length).toBe(1);
      expect(rows[0].department_id).toBe(deptId);
      expect(rows[0].is_active).toBe(true);
    });

    it('skips non-officer roles', async () => {
      const userId = uuidv4();
      const envelope = makeEnvelope('user.registered', {
        userId,
        email: 'citizen@test.com',
        fullName: 'Test Citizen',
        role: 'citizen',
        departmentId: null,
      });

      const outcome = await handleUserRegistered({ pool: pg.pool, envelope });

      expect(outcome.result).toBe('skipped');
      expect(outcome.upserted).toBe(false);

      const { rows } = await pg.pool.query(
        `SELECT 1 FROM officers WHERE user_id = $1`,
        [userId]
      );
      expect(rows.length).toBe(0);
    });

    it('skips admin roles', async () => {
      const userId = uuidv4();
      const envelope = makeEnvelope('user.registered', {
        userId,
        email: 'admin@test.com',
        fullName: 'Test Admin',
        role: 'admin',
        departmentId: null,
      });

      const outcome = await handleUserRegistered({ pool: pg.pool, envelope });

      expect(outcome.result).toBe('skipped');

      const { rows } = await pg.pool.query(
        `SELECT 1 FROM officers WHERE user_id = $1`,
        [userId]
      );
      expect(rows.length).toBe(0);
    });

    it('is idempotent — same event twice creates one officer row', async () => {
      const userId = uuidv4();
      const envelope = makeEnvelope('user.registered', {
        userId,
        email: 'idempotent@test.com',
        fullName: 'Idempotent Officer',
        role: 'officer',
        departmentId: uuidv4(),
      });

      await handleUserRegistered({ pool: pg.pool, envelope });
      const outcome2 = await handleUserRegistered({ pool: pg.pool, envelope });

      expect(outcome2.result).toBe('duplicate');

      const { rows } = await pg.pool.query(
        `SELECT COUNT(*) FROM officers WHERE user_id = $1`,
        [userId]
      );
      expect(parseInt(rows[0].count, 10)).toBe(1);
    });

    it('handles officer with no department', async () => {
      const userId = uuidv4();
      const envelope = makeEnvelope('user.registered', {
        userId,
        email: 'nodept@test.com',
        fullName: 'No Dept Officer',
        role: 'officer',
        departmentId: null,
      });

      await handleUserRegistered({ pool: pg.pool, envelope });

      const { rows } = await pg.pool.query(
        `SELECT department_id FROM officers WHERE user_id = $1`,
        [userId]
      );
      expect(rows[0].department_id).toBeNull();
    });
  });

  // ─── user.updated ─────────────────────────────────────────────────────────

  describe('handleUserUpdated', () => {
    it('updates officer row with newer event', async () => {
      const userId = uuidv4();
      const deptId1 = uuidv4();
      const deptId2 = uuidv4();

      // Seed an officer
      const t1 = '2024-01-01T10:00:00.000Z';
      const t2 = '2024-01-01T11:00:00.000Z';

      const registeredEnvelope = makeEnvelope(
        'user.registered',
        {
          userId,
          email: 'update@test.com',
          fullName: 'Update Officer',
          role: 'officer',
          departmentId: deptId1,
        },
        t1
      );
      await handleUserRegistered({ pool: pg.pool, envelope: registeredEnvelope });

      // Send a user.updated with a newer timestamp and new department
      const updatedEnvelope = makeEnvelope(
        'user.updated',
        {
          userId,
          email: 'update@test.com',
          fullName: 'Update Officer',
          role: 'officer',
          departmentId: deptId2,
          isActive: true,
        },
        t2
      );
      const outcome = await handleUserUpdated({ pool: pg.pool, envelope: updatedEnvelope });

      expect(outcome.result).toBe('processed');

      const { rows } = await pg.pool.query(
        `SELECT department_id, is_active FROM officers WHERE user_id = $1`,
        [userId]
      );
      expect(rows[0].department_id).toBe(deptId2);
      expect(rows[0].is_active).toBe(true);
    });

    it('does NOT overwrite with a stale (older) event', async () => {
      const userId = uuidv4();
      const deptId1 = uuidv4();
      const deptId2 = uuidv4();

      const t1 = '2024-01-02T10:00:00.000Z'; // newer
      const t2 = '2024-01-01T10:00:00.000Z'; // older (stale)

      // Seed with the newer event first
      const registeredEnvelope = makeEnvelope(
        'user.registered',
        {
          userId,
          email: 'stale@test.com',
          fullName: 'Stale Officer',
          role: 'officer',
          departmentId: deptId1,
        },
        t1
      );
      await handleUserRegistered({ pool: pg.pool, envelope: registeredEnvelope });

      // Try to update with an older timestamp
      const staleEnvelope = makeEnvelope(
        'user.updated',
        {
          userId,
          email: 'stale@test.com',
          fullName: 'Stale Officer',
          role: 'officer',
          departmentId: deptId2,
          isActive: false,
        },
        t2
      );
      await handleUserUpdated({ pool: pg.pool, envelope: staleEnvelope });

      // The original deptId1 should NOT be overwritten
      const { rows } = await pg.pool.query(
        `SELECT department_id, is_active FROM officers WHERE user_id = $1`,
        [userId]
      );
      expect(rows[0].department_id).toBe(deptId1);
      expect(rows[0].is_active).toBe(true);
    });

    it('sets is_active = false when role changes away from officer', async () => {
      const userId = uuidv4();
      const t1 = '2024-01-01T10:00:00.000Z';
      const t2 = '2024-01-01T11:00:00.000Z';

      const registeredEnvelope = makeEnvelope(
        'user.registered',
        {
          userId,
          email: 'demote@test.com',
          fullName: 'Demote Officer',
          role: 'officer',
          departmentId: uuidv4(),
        },
        t1
      );
      await handleUserRegistered({ pool: pg.pool, envelope: registeredEnvelope });

      // User gets demoted to citizen
      const updatedEnvelope = makeEnvelope(
        'user.updated',
        {
          userId,
          email: 'demote@test.com',
          fullName: 'Demote Officer',
          role: 'citizen',
          departmentId: null,
          isActive: true,
        },
        t2
      );
      await handleUserUpdated({ pool: pg.pool, envelope: updatedEnvelope });

      const { rows } = await pg.pool.query(
        `SELECT is_active FROM officers WHERE user_id = $1`,
        [userId]
      );
      expect(rows[0].is_active).toBe(false);
    });

    it('is idempotent — same user.updated event twice causes one update', async () => {
      const userId = uuidv4();
      const t1 = '2024-01-01T09:00:00.000Z';
      const t2 = '2024-01-01T10:00:00.000Z';

      // Register first
      await handleUserRegistered({
        pool: pg.pool,
        envelope: makeEnvelope(
          'user.registered',
          {
            userId,
            email: 'idem2@test.com',
            fullName: 'Idem Officer',
            role: 'officer',
            departmentId: null,
          },
          t1
        ),
      });

      const updatedEnvelope = makeEnvelope(
        'user.updated',
        {
          userId,
          email: 'idem2@test.com',
          fullName: 'Idem Officer',
          role: 'officer',
          departmentId: null,
          isActive: true,
        },
        t2
      );

      await handleUserUpdated({ pool: pg.pool, envelope: updatedEnvelope });
      const outcome2 = await handleUserUpdated({ pool: pg.pool, envelope: updatedEnvelope });

      expect(outcome2.result).toBe('duplicate');

      const { rows } = await pg.pool.query(
        `SELECT COUNT(*) FROM officers WHERE user_id = $1`,
        [userId]
      );
      expect(parseInt(rows[0].count, 10)).toBe(1);
    });

    it('creates officer row for a user.updated for new officer not seen before', async () => {
      const userId = uuidv4();
      const deptId = uuidv4();
      const t1 = '2024-01-01T10:00:00.000Z';

      const updatedEnvelope = makeEnvelope(
        'user.updated',
        {
          userId,
          email: 'new-officer@test.com',
          fullName: 'New Officer',
          role: 'officer',
          departmentId: deptId,
          isActive: true,
        },
        t1
      );

      const outcome = await handleUserUpdated({ pool: pg.pool, envelope: updatedEnvelope });
      expect(outcome.result).toBe('processed');

      const { rows } = await pg.pool.query(
        `SELECT department_id, is_active FROM officers WHERE user_id = $1`,
        [userId]
      );
      expect(rows.length).toBe(1);
      expect(rows[0].department_id).toBe(deptId);
      expect(rows[0].is_active).toBe(true);
    });
  });
});
