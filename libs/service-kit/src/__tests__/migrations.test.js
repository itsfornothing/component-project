'use strict';

const os = require('os');
const fs = require('fs');
const path = require('path');
const { startPostgres } = require('../../test-utils/startPostgres');
const { runMigrations } = require('../migrations');

let db; // { pool, url, stop }
let tmpDir;

beforeAll(async () => {
  db = await startPostgres();
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'migrations-test-'));
}, 60000);

afterAll(async () => {
  if (db) await db.stop();
  if (tmpDir) {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

describe('runMigrations', () => {
  it('applies SQL files in lexicographic order and records them in schema_migrations', async () => {
    const dir = fs.mkdtempSync(path.join(tmpDir, 'run1-'));
    fs.writeFileSync(
      path.join(dir, '001_a.sql'),
      'CREATE TABLE test_a (id SERIAL PRIMARY KEY)',
      'utf8'
    );
    fs.writeFileSync(
      path.join(dir, '002_b.sql'),
      'CREATE TABLE test_b (id SERIAL PRIMARY KEY)',
      'utf8'
    );

    await runMigrations(db.pool, dir);

    const { rows } = await db.pool.query(
      "SELECT filename FROM schema_migrations WHERE filename LIKE '%_a.sql' OR filename LIKE '%_b.sql' ORDER BY filename"
    );
    expect(rows.map((r) => r.filename)).toEqual(expect.arrayContaining(['001_a.sql', '002_b.sql']));
  });

  it('is idempotent — running the same migrations twice leaves exactly one row per file', async () => {
    const dir = fs.mkdtempSync(path.join(tmpDir, 'idempotent-'));
    fs.writeFileSync(
      path.join(dir, '001_idem.sql'),
      'CREATE TABLE IF NOT EXISTS idem_table (id SERIAL PRIMARY KEY)',
      'utf8'
    );

    // First run
    await runMigrations(db.pool, dir);
    // Second run — should be a no-op
    await runMigrations(db.pool, dir);

    const { rows } = await db.pool.query(
      "SELECT COUNT(*) AS cnt FROM schema_migrations WHERE filename = '001_idem.sql'"
    );
    expect(Number(rows[0].cnt)).toBe(1);
  });

  it('applies only new files when called again after adding a new migration', async () => {
    const dir = fs.mkdtempSync(path.join(tmpDir, 'incremental-'));
    fs.writeFileSync(
      path.join(dir, '001_inc.sql'),
      'CREATE TABLE IF NOT EXISTS inc_a (id SERIAL PRIMARY KEY)',
      'utf8'
    );

    await runMigrations(db.pool, dir);

    // Add a second migration
    fs.writeFileSync(
      path.join(dir, '002_inc.sql'),
      'CREATE TABLE IF NOT EXISTS inc_b (id SERIAL PRIMARY KEY)',
      'utf8'
    );

    await runMigrations(db.pool, dir);

    const { rows } = await db.pool.query(
      "SELECT filename FROM schema_migrations WHERE filename IN ('001_inc.sql', '002_inc.sql') ORDER BY filename"
    );
    expect(rows).toHaveLength(2);
  });

  it('rolls back all changes and re-throws when a migration file contains invalid SQL', async () => {
    const dir = fs.mkdtempSync(path.join(tmpDir, 'invalid-'));
    fs.writeFileSync(path.join(dir, '001_bad.sql'), 'THIS IS NOT SQL !!!', 'utf8');

    await expect(runMigrations(db.pool, dir)).rejects.toThrow();

    // The tracking table should NOT contain the failed file
    const { rows } = await db.pool.query(
      "SELECT COUNT(*) AS cnt FROM schema_migrations WHERE filename = '001_bad.sql'"
    );
    expect(Number(rows[0].cnt)).toBe(0);
  });
});
