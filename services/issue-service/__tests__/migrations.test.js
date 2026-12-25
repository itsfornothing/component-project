'use strict';

/**
 * Data-layer tests for issue-service migrations.
 *
 * Validates: Requirements 5.2, 5.3, 6.5, 25.2 (design schema for issue_db)
 */

const path = require('path');
const { startPostgres } = require('@civic-link/service-kit/test-utils');
const { runMigrations } = require('@civic-link/service-kit');

const MIGRATIONS_DIR = path.resolve(__dirname, '../src/migrations');

const SEEDED_CATEGORIES = [
  'Drainage',
  'Other',
  'Road Damage',
  'Streetlight',
  'Waste Collection',
  'Water Interruption',
];

describe('issue-service migrations', () => {
  let pg;

  beforeAll(async () => {
    pg = await startPostgres();
    await runMigrations(pg.pool, MIGRATIONS_DIR);
  }, 120000);

  afterAll(async () => {
    if (pg) await pg.stop();
  }, 30000);

  it('seeds the six categories idempotently', async () => {
    const first = await pg.pool.query('SELECT name FROM categories ORDER BY name');
    expect(first.rows.map((r) => r.name)).toEqual(SEEDED_CATEGORIES);

    await runMigrations(pg.pool, MIGRATIONS_DIR);

    const second = await pg.pool.query('SELECT name FROM categories ORDER BY name');
    expect(second.rows.map((r) => r.name)).toEqual(SEEDED_CATEGORIES);
  });

  it('creates the reports table with the design columns', async () => {
    const { rows } = await pg.pool.query(
      `SELECT column_name, data_type, is_nullable, column_default, numeric_precision, numeric_scale
       FROM information_schema.columns
       WHERE table_name = 'reports'`
    );
    const columns = Object.fromEntries(rows.map((r) => [r.column_name, r]));

    expect(Object.keys(columns).sort()).toEqual(
      [
        'address_text',
        'assignment_event_at',
        'category_id',
        'citizen_id',
        'created_at',
        'department_id',
        'description',
        'id',
        'latitude',
        'longitude',
        'officer_id',
        'photo_url',
        'thumb_url',
        'status',
        'status_event_at',
        'title',
        'updated_at',
      ].sort()
    );

    expect(columns.id.data_type).toBe('uuid');
    expect(columns.citizen_id.is_nullable).toBe('NO');
    expect(columns.title.is_nullable).toBe('NO');
    expect(columns.description.is_nullable).toBe('NO');
    expect(columns.category_id.data_type).toBe('integer');
    expect(columns.category_id.is_nullable).toBe('YES');
    expect(columns.latitude.data_type).toBe('numeric');
    expect(columns.latitude.numeric_precision).toBe(9);
    expect(columns.latitude.numeric_scale).toBe(6);
    expect(columns.latitude.is_nullable).toBe('NO');
    expect(columns.longitude.numeric_precision).toBe(9);
    expect(columns.longitude.numeric_scale).toBe(6);
    expect(columns.longitude.is_nullable).toBe('NO');
    expect(columns.status.is_nullable).toBe('NO');
    expect(columns.photo_url.data_type).toBe('text');
    expect(columns.photo_url.is_nullable).toBe('YES');
    expect(columns.thumb_url.data_type).toBe('text');
    expect(columns.thumb_url.is_nullable).toBe('YES');
    expect(columns.status.column_default).toContain('Submitted');
    expect(columns.status_event_at.data_type).toBe('timestamp with time zone');
    expect(columns.assignment_event_at.data_type).toBe('timestamp with time zone');
  });

  it('has all required indexes on reports', async () => {
    const { rows } = await pg.pool.query(
      `SELECT indexname, indexdef FROM pg_indexes WHERE tablename = 'reports'`
    );
    const defs = rows.map((r) => r.indexdef).join('\n');

    expect(defs).toMatch(/\(citizen_id, created_at DESC\)/);
    expect(defs).toMatch(/\(status\)/);
    expect(defs).toMatch(/\(department_id\)/);
    expect(defs).toMatch(/\(created_at\)/);
  });

  it('enforces the status CHECK constraint', async () => {
    const category = await pg.pool.query(`SELECT id FROM categories WHERE name = 'Road Damage'`);
    await expect(
      pg.pool.query(
        `INSERT INTO reports (citizen_id, title, description, category_id, latitude, longitude, status)
         VALUES (gen_random_uuid(), 'Bad status', 'desc', $1, 51.5, -0.1, 'Unknown')`,
        [category.rows[0].id]
      )
    ).rejects.toMatchObject({ code: '23514' });
  });

  it('enforces NOT NULL description and FK category_id', async () => {
    const category = await pg.pool.query(`SELECT id FROM categories WHERE name = 'Other'`);

    await expect(
      pg.pool.query(
        `INSERT INTO reports (citizen_id, title, description, category_id, latitude, longitude)
         VALUES (gen_random_uuid(), 'No description', NULL, $1, 51.5, -0.1)`,
        [category.rows[0].id]
      )
    ).rejects.toMatchObject({ code: '23502' });

    await expect(
      pg.pool.query(
        `INSERT INTO reports (citizen_id, title, description, category_id, latitude, longitude)
         VALUES (gen_random_uuid(), 'Bad category', 'desc', 999999, 51.5, -0.1)`
      )
    ).rejects.toMatchObject({ code: '23503' });
  });

  it('creates processed_events and outbox tables', async () => {
    const processed = await pg.pool.query(
      `SELECT column_name FROM information_schema.columns WHERE table_name = 'processed_events'`
    );
    expect(processed.rows.map((r) => r.column_name).sort()).toEqual(['event_id', 'processed_at']);

    const outbox = await pg.pool.query(
      `SELECT column_name FROM information_schema.columns WHERE table_name = 'outbox'`
    );
    expect(outbox.rows.map((r) => r.column_name).sort()).toEqual([
      'created_at',
      'id',
      'payload',
      'routing_key',
      'sent_at',
    ]);

    const outboxIndex = await pg.pool.query(
      `SELECT indexdef FROM pg_indexes WHERE tablename = 'outbox'`
    );
    expect(outboxIndex.rows.map((r) => r.indexdef).join('\n')).toMatch(/WHERE \(sent_at IS NULL\)/);
  });
});
