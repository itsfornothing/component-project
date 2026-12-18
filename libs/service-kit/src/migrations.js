'use strict';

const fs = require('fs');
const path = require('path');

const ADVISORY_LOCK_KEY = 123456789; // deterministic per-service lock key

/**
 * Applies pending SQL migration files from `dir` to the database
 * reachable via `pool`, in lexicographic filename order.
 *
 * Rules:
 *   - Creates `schema_migrations(filename TEXT PRIMARY KEY, applied_at TIMESTAMPTZ)` on first run.
 *   - Guards the entire operation with `pg_advisory_xact_lock` so that two
 *     service instances starting at the same time cannot double-apply a file.
 *   - Skips files already recorded in `schema_migrations` (idempotent).
 *
 * @param {import('pg').Pool} pool
 * @param {string} dir  Absolute path to the directory containing *.sql files
 */
async function runMigrations(pool, dir) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Serialise concurrent startups
    await client.query(`SELECT pg_advisory_xact_lock(${ADVISORY_LOCK_KEY})`);

    // Ensure the tracking table exists
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        filename   TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    // Find already-applied files
    const { rows: applied } = await client.query(
      'SELECT filename FROM schema_migrations ORDER BY filename'
    );
    const appliedSet = new Set(applied.map((r) => r.filename));

    // Collect and sort migration files
    const files = fs
      .readdirSync(dir)
      .filter((f) => f.endsWith('.sql'))
      .sort();

    for (const file of files) {
      if (appliedSet.has(file)) continue;

      const sql = fs.readFileSync(path.join(dir, file), 'utf8');
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations (filename) VALUES ($1)', [file]);
    }

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

module.exports = { runMigrations };
