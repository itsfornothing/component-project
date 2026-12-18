'use strict';

const { GenericContainer, Wait } = require('testcontainers');
const { Pool } = require('pg');

// Tests call stop() explicitly. Default Ryuk off so the test suite does not
// need to pull the reaper image (which may be blocked on restricted networks);
// set TESTCONTAINERS_RYUK_DISABLED=false to opt back in.
if (process.env.TESTCONTAINERS_RYUK_DISABLED === undefined) {
  process.env.TESTCONTAINERS_RYUK_DISABLED = 'true';
}

const POSTGRES_IMAGE = 'postgres:16-alpine';
const POSTGIS_IMAGE = 'postgis/postgis:16-3.4-alpine';

/**
 * Starts a Testcontainers PostgreSQL (or PostGIS) container and returns a
 * connected pool plus a stop function.
 *
 * @param {{ postgis?: boolean }} options
 * @returns {Promise<{ pool: import('pg').Pool, url: string, stop: () => Promise<void> }>}
 */
async function startPostgres({ postgis = false } = {}) {
  const image = postgis ? POSTGIS_IMAGE : POSTGRES_IMAGE;

  const container = await new GenericContainer(image)
    .withEnvironment({
      POSTGRES_USER: 'test',
      POSTGRES_PASSWORD: 'test',
      POSTGRES_DB: 'testdb',
    })
    .withExposedPorts(5432)
    .withWaitStrategy(Wait.forLogMessage('database system is ready to accept connections', 2))
    .start();

  const host = container.getHost();
  const port = container.getMappedPort(5432);
  const url = `postgres://test:test@${host}:${port}/testdb`;

  const pool = new Pool({ connectionString: url });

  let stopped = false;
  async function stop() {
    if (stopped) return;
    stopped = true;
    await pool.end();
    await container.stop();
  }

  return { pool, url, stop };
}

module.exports = { startPostgres };
