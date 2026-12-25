'use strict';

/**
 * Feature: civic-link, Property 8: Analytics facts populated from events only
 *
 * For any permutation and duplication of one report's events with
 * monotonically increasing occurredAt, the final report_facts row is
 * identical to natural-order delivery.
 *
 * Validates: Requirements 18.1, 18.2, 25.2
 */

const path = require('path');
const { randomUUID: uuidv4 } = require('crypto');
const fc = require('fast-check');
const { startPostgres } = require('@civic-link/service-kit/test-utils');
const { runMigrations } = require('@civic-link/service-kit');
const { validate } = require('@civic-link/event-contracts');
const {
  handleReportSubmitted,
  handleReportAssigned,
  handleReportStatusChanged,
} = require('../services/analytics.service');

/** Build a minimal event envelope */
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

/** Dispatch an envelope to the right handler */
async function dispatch(pool, envelope) {
  if (envelope.eventType === 'report.submitted') {
    return handleReportSubmitted({ pool, envelope });
  }
  if (envelope.eventType === 'report.assigned') {
    return handleReportAssigned({ pool, envelope });
  }
  if (envelope.eventType === 'report.status_changed') {
    return handleReportStatusChanged({ pool, envelope });
  }
  throw new Error(`Unknown event type: ${envelope.eventType}`);
}

/** Fetch the report_facts row for a given reportId */
async function fetchFact(pool, reportId) {
  const { rows } = await pool.query('SELECT * FROM report_facts WHERE report_id = $1', [reportId]);
  return rows[0] || null;
}

describe('analytics-service: report_facts consumers', () => {
  let pg;

  beforeAll(async () => {
    pg = await startPostgres({ postgis: false });
    const migrationsDir = path.join(__dirname, '../migrations');
    await runMigrations(pg.pool, migrationsDir);
  }, 120000);

  afterAll(async () => {
    if (pg) await pg.stop();
  });

  // ─── 1. status_changed arriving before submitted ───────────────────────────

  describe('status_changed arriving before report.submitted', () => {
    it('creates a valid row with null category, created_at, lat, lng and correct status', async () => {
      const reportId = uuidv4();
      const citizenId = uuidv4();
      const statusOccurredAt = '2024-05-01T10:30:00.000Z';

      const statusEnvelope = makeEnvelope(
        'report.status_changed',
        { reportId, citizenId, toStatus: 'Assigned', viaAssignment: false },
        statusOccurredAt
      );

      await handleReportStatusChanged({ pool: pg.pool, envelope: statusEnvelope });

      const row = await fetchFact(pg.pool, reportId);
      expect(row).not.toBeNull();
      expect(row.report_id).toBe(reportId);
      expect(row.status).toBe('Assigned');
      expect(row.category).toBeNull();
      expect(row.created_at).toBeNull();
      expect(row.latitude).toBeNull();
      expect(row.longitude).toBeNull();
    });

    it('later report.submitted fills citizen_id, title, category and keeps existing status', async () => {
      const reportId = uuidv4();
      const citizenId = uuidv4();

      await handleReportStatusChanged({
        pool: pg.pool,
        envelope: makeEnvelope(
          'report.status_changed',
          { reportId, citizenId, toStatus: 'Assigned', viaAssignment: false },
          '2024-05-01T10:30:00.000Z'
        ),
      });

      await handleReportSubmitted({
        pool: pg.pool,
        envelope: makeEnvelope(
          'report.submitted',
          {
            reportId,
            citizenId,
            category: 'Roads',
            title: 'Late submitted title',
            latitude: 51.5,
            longitude: -0.1,
            createdAt: '2024-05-01T10:00:00.000Z',
          },
          '2024-05-01T10:00:00.000Z'
        ),
      });

      const row = await fetchFact(pg.pool, reportId);
      expect(row.status).toBe('Assigned');
      expect(row.citizen_id).toBe(citizenId);
      expect(row.title).toBe('Late submitted title');
      expect(row.category).toBe('Roads');
      expect(row.latitude).toBeCloseTo(51.5);
      expect(row.longitude).toBeCloseTo(-0.1);
    });
  });

  // ─── 1b. report.assigned without assignedAt falls back to occurredAt ───────

  describe('report.assigned timestamp fallback', () => {
    it('uses envelope.occurredAt as assigned_at when event data has no assignedAt', async () => {
      const reportId = uuidv4();
      const citizenId = uuidv4();
      const departmentId = uuidv4();
      const occurredAt = '2024-05-02T11:00:00.000Z';

      await handleReportSubmitted({
        pool: pg.pool,
        envelope: makeEnvelope(
          'report.submitted',
          {
            reportId,
            citizenId,
            category: 'Water',
            title: 'Assigned without explicit timestamp',
            latitude: 51.5,
            longitude: -0.1,
            createdAt: '2024-05-02T10:00:00.000Z',
          },
          '2024-05-02T10:00:00.000Z'
        ),
      });

      // report.assigned.v1 schema does not include assignedAt
      await handleReportAssigned({
        pool: pg.pool,
        envelope: makeEnvelope(
          'report.assigned',
          {
            reportId,
            citizenId,
            departmentId,
            departmentName: 'Water Dept',
            officerId: null,
            assignedBy: uuidv4(),
          },
          occurredAt
        ),
      });

      const row = await fetchFact(pg.pool, reportId);
      expect(row.department_id).toBe(departmentId);
      expect(row.department_name).toBe('Water Dept');
      expect(new Date(row.assigned_at).toISOString()).toBe(occurredAt);
      expect(new Date(row.assignment_event_at).toISOString()).toBe(occurredAt);
    });
  });

  // ─── 2. Stale-event does not overwrite recent data ─────────────────────────

  describe('stale event does not overwrite a more-recent field', () => {
    it('an older occurredAt on a second submitted event does not overwrite submitted_event_at', async () => {
      const reportId = uuidv4();
      const citizenId = uuidv4();

      const newerEnvelope = makeEnvelope(
        'report.submitted',
        {
          reportId,
          citizenId,
          category: 'Roads',
          title: 'Pothole',
          latitude: 51.5,
          longitude: -0.1,
          createdAt: '2024-05-01T10:00:00.000Z',
        },
        '2024-05-01T10:00:00.000Z'
      );
      const olderEnvelope = makeEnvelope(
        'report.submitted',
        {
          reportId,
          citizenId,
          category: 'Water',
          title: 'Old Title',
          latitude: 52.0,
          longitude: -0.2,
          createdAt: '2024-04-30T09:00:00.000Z',
        },
        '2024-04-30T09:00:00.000Z'
      );

      // Deliver newer first, then stale
      await handleReportSubmitted({ pool: pg.pool, envelope: newerEnvelope });
      await handleReportSubmitted({ pool: pg.pool, envelope: olderEnvelope });

      const row = await fetchFact(pg.pool, reportId);
      expect(row.category).toBe('Roads');
      expect(row.title).toBe('Pothole');
      expect(new Date(row.submitted_event_at).toISOString()).toBe('2024-05-01T10:00:00.000Z');
    });

    it('an older status_changed does not overwrite a newer status', async () => {
      const reportId = uuidv4();
      const citizenId = uuidv4();

      const newerStatus = makeEnvelope(
        'report.status_changed',
        { reportId, citizenId, toStatus: 'InProgress', viaAssignment: false },
        '2024-05-02T12:00:00.000Z'
      );
      const olderStatus = makeEnvelope(
        'report.status_changed',
        { reportId, citizenId, toStatus: 'Submitted', viaAssignment: false },
        '2024-05-01T08:00:00.000Z'
      );

      await handleReportStatusChanged({ pool: pg.pool, envelope: newerStatus });
      await handleReportStatusChanged({ pool: pg.pool, envelope: olderStatus });

      const row = await fetchFact(pg.pool, reportId);
      expect(row.status).toBe('InProgress');
    });
  });

  // ─── 3. Idempotency via processOnce ────────────────────────────────────────

  describe('idempotency', () => {
    it('processing the same event twice leaves one processed_events row and same state', async () => {
      const reportId = uuidv4();
      const citizenId = uuidv4();
      const eventId = uuidv4();
      const occurredAt = '2024-05-01T09:00:00.000Z';

      const envelope = makeEnvelope(
        'report.submitted',
        {
          reportId,
          citizenId,
          category: 'Roads',
          title: 'Crack',
          latitude: 51.5,
          longitude: -0.1,
          createdAt: occurredAt,
        },
        occurredAt,
        eventId
      );

      const r1 = await handleReportSubmitted({ pool: pg.pool, envelope });
      const r2 = await handleReportSubmitted({ pool: pg.pool, envelope });

      expect(r1.result).toBe('processed');
      expect(r2.result).toBe('duplicate');

      const { rows } = await pg.pool.query(
        'SELECT COUNT(*) AS cnt FROM processed_events WHERE event_id = $1',
        [eventId]
      );
      expect(parseInt(rows[0].cnt, 10)).toBe(1);
    });

    it('processing the same report.assigned event twice leaves one processed_events row', async () => {
      const reportId = uuidv4();
      const citizenId = uuidv4();
      const deptId = uuidv4();
      const eventId = uuidv4();
      const occurredAt = '2024-05-01T11:00:00.000Z';

      const envelope = makeEnvelope(
        'report.assigned',
        {
          reportId,
          citizenId,
          departmentId: deptId,
          departmentName: 'Roads Dept',
          assignedAt: occurredAt,
        },
        occurredAt,
        eventId
      );

      const r1 = await handleReportAssigned({ pool: pg.pool, envelope });
      const r2 = await handleReportAssigned({ pool: pg.pool, envelope });

      expect(r1.result).toBe('processed');
      expect(r2.result).toBe('duplicate');

      const { rows } = await pg.pool.query(
        'SELECT COUNT(*) AS cnt FROM processed_events WHERE event_id = $1',
        [eventId]
      );
      expect(parseInt(rows[0].cnt, 10)).toBe(1);
    });

    it('processing the same report.status_changed event twice leaves one processed_events row', async () => {
      const reportId = uuidv4();
      const citizenId = uuidv4();
      const eventId = uuidv4();
      const occurredAt = '2024-05-01T12:00:00.000Z';

      const envelope = makeEnvelope(
        'report.status_changed',
        { reportId, citizenId, toStatus: 'Resolved', viaAssignment: false },
        occurredAt,
        eventId
      );

      const r1 = await handleReportStatusChanged({ pool: pg.pool, envelope });
      const r2 = await handleReportStatusChanged({ pool: pg.pool, envelope });

      expect(r1.result).toBe('processed');
      expect(r2.result).toBe('duplicate');

      const { rows } = await pg.pool.query(
        'SELECT COUNT(*) AS cnt FROM processed_events WHERE event_id = $1',
        [eventId]
      );
      expect(parseInt(rows[0].cnt, 10)).toBe(1);
    });
  });

  // ─── 4. resolved_at is set correctly on Resolved status ───────────────────

  describe('resolved_at field', () => {
    it('sets resolved_at when toStatus is Resolved', async () => {
      const reportId = uuidv4();
      const citizenId = uuidv4();
      const occurredAt = '2024-05-10T16:00:00.000Z';

      const envelope = makeEnvelope(
        'report.status_changed',
        { reportId, citizenId, toStatus: 'Resolved', viaAssignment: false },
        occurredAt
      );

      await handleReportStatusChanged({ pool: pg.pool, envelope });

      const row = await fetchFact(pg.pool, reportId);
      expect(row.status).toBe('Resolved');
      expect(new Date(row.resolved_at).toISOString()).toBe(occurredAt);
    });

    it('does not overwrite resolved_at when a later non-Resolved event arrives', async () => {
      const reportId = uuidv4();
      const citizenId = uuidv4();
      const resolvedAt = '2024-05-10T16:00:00.000Z';
      const laterAssignedAt = '2024-05-11T09:00:00.000Z';

      await handleReportStatusChanged({
        pool: pg.pool,
        envelope: makeEnvelope(
          'report.status_changed',
          { reportId, citizenId, toStatus: 'Resolved', viaAssignment: false },
          resolvedAt
        ),
      });

      // A hypothetical later status_changed with a non-Resolved status
      await handleReportStatusChanged({
        pool: pg.pool,
        envelope: makeEnvelope(
          'report.status_changed',
          { reportId, citizenId, toStatus: 'Assigned', viaAssignment: false },
          laterAssignedAt
        ),
      });

      const row = await fetchFact(pg.pool, reportId);
      // resolved_at should be preserved from the first event
      expect(new Date(row.resolved_at).toISOString()).toBe(resolvedAt);
      // status reflects the newer event
      expect(row.status).toBe('Assigned');
    });
  });

  // ─── 5. Property 8: Permutation + duplication idempotency ─────────────────

  describe('Feature: civic-link, Property 8: Analytics facts populated from events only', () => {
    /**
     * Strategy: for a single report generate three schema-valid events
     * (submitted, assigned, status_changed) each with a distinct monotonically
     * increasing occurredAt. Deliver them in a fast-check-generated permutation
     * and duplicate two of them. The final report_facts row must equal the row
     * produced by natural (chronological) delivery.
     *
     * Validates: Requirements 18.1, 18.2
     */
    it('holds across 100 fast-check iterations', async () => {
      await fc.assert(
        fc.asyncProperty(
          fc.record({
            reportId: fc.uuid(),
            citizenId: fc.uuid(),
            deptId: fc.uuid(),
            category: fc.constantFrom('Roads', 'Water', 'Sanitation', 'Electricity', 'Drainage'),
            title: fc.string({ minLength: 3, maxLength: 30 }),
            latitude: fc.double({ min: -90, max: 90, noNaN: true }),
            longitude: fc.double({ min: -180, max: 180, noNaN: true }),
            toStatus: fc.constantFrom('Assigned', 'InProgress', 'Resolved'),
            // A permutation of [0, 1, 2] driving the delivery order
            order: fc.uniqueArray(fc.integer({ min: 0, max: 2 }), {
              minLength: 3,
              maxLength: 3,
            }),
            // Three strictly increasing timestamps
            ts: fc
              .integer({ min: 0, max: 86400 * 365 })
              .chain((base) =>
                fc.tuple(
                  fc.constant(base),
                  fc.integer({ min: 1, max: 3600 }),
                  fc.integer({ min: 1, max: 3600 })
                )
              )
              .map(([base, d1, d2]) => {
                const epoch = new Date('2024-01-01T00:00:00.000Z').getTime();
                const t0 = new Date(epoch + base * 1000).toISOString();
                const t1 = new Date(epoch + base * 1000 + d1 * 1000).toISOString();
                const t2 = new Date(epoch + base * 1000 + d1 * 1000 + d2 * 1000).toISOString();
                return [t0, t1, t2];
              }),
          }),
          async ({
            reportId,
            citizenId,
            deptId,
            category,
            title,
            latitude,
            longitude,
            toStatus,
            order,
            ts,
          }) => {
            const [t0, t1, t2] = ts;

            // Build three canonical, schema-valid envelopes with stable eventIds
            const submittedData = {
              reportId,
              citizenId,
              category,
              title,
              latitude,
              longitude,
              createdAt: t0,
            };
            const assignedData = {
              reportId,
              citizenId,
              departmentId: deptId,
              departmentName: 'Test Dept',
              officerId: null,
              assignedBy: uuidv4(),
            };
            const statusData = {
              reportId,
              citizenId,
              fromStatus: 'Assigned',
              toStatus,
              changedBy: uuidv4(),
              note: null,
              viaAssignment: false,
            };

            // Fixtures must satisfy the published event contracts
            expect(() => validate('report.submitted', submittedData)).not.toThrow();
            expect(() => validate('report.assigned', assignedData)).not.toThrow();
            expect(() => validate('report.status_changed', statusData)).not.toThrow();

            const submittedEnv = makeEnvelope('report.submitted', submittedData, t0);
            const assignedEnv = makeEnvelope('report.assigned', assignedData, t1);
            const statusEnv = makeEnvelope('report.status_changed', statusData, t2);

            // ── Natural order delivery (reference) ──
            await dispatch(pg.pool, submittedEnv);
            await dispatch(pg.pool, assignedEnv);
            await dispatch(pg.pool, statusEnv);
            const reference = await fetchFact(pg.pool, reportId);

            // Clean up
            await pg.pool.query('DELETE FROM report_facts WHERE report_id = $1', [reportId]);
            await pg.pool.query('DELETE FROM processed_events WHERE event_id = ANY($1::text[])', [
              [submittedEnv.eventId, assignedEnv.eventId, statusEnv.eventId],
            ]);

            // ── Shuffled + duplicated delivery ──
            const all = [submittedEnv, assignedEnv, statusEnv];
            const shuffled = order.map((index) => all[index]);
            const withDuplicates = [...shuffled, shuffled[0], shuffled[1]]; // duplicate first two

            for (const env of withDuplicates) {
              await dispatch(pg.pool, env);
            }

            const actual = await fetchFact(pg.pool, reportId);

            // The final rows must match in every significant field
            expect(actual.status).toBe(reference.status);
            expect(actual.category).toBe(reference.category);
            expect(actual.title).toBe(reference.title);
            expect(actual.citizen_id).toBe(reference.citizen_id);
            expect(actual.department_id).toBe(reference.department_id);
            expect(actual.department_name).toBe(reference.department_name);
            expect(new Date(actual.submitted_event_at).toISOString()).toBe(
              new Date(reference.submitted_event_at).toISOString()
            );
            expect(new Date(actual.assigned_at).toISOString()).toBe(
              new Date(reference.assigned_at).toISOString()
            );
            expect(new Date(actual.status_event_at).toISOString()).toBe(
              new Date(reference.status_event_at).toISOString()
            );
            expect(new Date(actual.assignment_event_at).toISOString()).toBe(
              new Date(reference.assignment_event_at).toISOString()
            );
            if (reference.resolved_at) {
              expect(new Date(actual.resolved_at).toISOString()).toBe(
                new Date(reference.resolved_at).toISOString()
              );
            } else {
              expect(actual.resolved_at).toBeNull();
            }

            // Clean up for next iteration
            await pg.pool.query('DELETE FROM report_facts WHERE report_id = $1', [reportId]);
            await pg.pool.query('DELETE FROM processed_events WHERE event_id = ANY($1::text[])', [
              [submittedEnv.eventId, assignedEnv.eventId, statusEnv.eventId],
            ]);
          }
        ),
        { numRuns: 100 }
      );
    }, 300000);
  });
});
