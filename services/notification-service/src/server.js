'use strict';

const { Pool } = require('pg');
const amqp = require('amqplib');
const path = require('path');
const { logger, connectWithBackoff, runMigrations } = require('@civic-link/service-kit');
const { createAuth } = require('@civic-link/auth-middleware');
const { loadConfig } = require('./config');
const { createApp } = require('./app');
const { createUserRegisteredConsumer } = require('./events/consumers/userRegistered.consumer');
const { createUserUpdatedConsumer } = require('./events/consumers/userUpdated.consumer');
const { createReportSubmittedConsumer } = require('./events/consumers/reportSubmitted.consumer');
const { createReportAssignedConsumer } = require('./events/consumers/reportAssigned.consumer');
const {
  createReportStatusChangedConsumer,
} = require('./events/consumers/reportStatusChanged.consumer');
const { retryPendingEmails } = require('./services/notification.service');

const log = logger('notification-service');

/**
 * Start the notification service in-process.
 *
 * @param {Object} config - Service configuration (database.url, port,
 *   rabbitmq.url, auth.jwksUrl, smtp).
 * @param {Object} [options]
 * @param {Object} [options.transporter] - Optional nodemailer transporter override.
 * @param {boolean} [options.retryEmails=true] - Enable the background retry job.
 * @returns {Promise<{
 *   app: import('express').Application,
 *   server: import('http').Server,
 *   port: number,
 *   url: string,
 *   pool: import('pg').Pool,
 *   connection: Object,
 *   stop: () => Promise<void>
 * }>}
 */
async function start(config, options = {}) {
  const { transporter, retryEmails = true } = options;

  // Connect to Postgres
  const pool = await connectWithBackoff(async () => {
    const p = new Pool({ connectionString: config.database.url });
    await p.query('SELECT 1');
    log.info('Connected to PostgreSQL');
    return p;
  });

  // Run migrations
  const migrationsDir = path.join(__dirname, 'migrations');
  await runMigrations(pool, migrationsDir);
  log.info('Migrations complete');

  // Connect to RabbitMQ
  const connection = await connectWithBackoff(async () => {
    const conn = await amqp.connect(config.rabbitmq.url);
    log.info('Connected to RabbitMQ');
    return conn;
  });

  // Start event consumers
  const consumerDeps = { pool, connection, transporter };
  const consumers = [
    await createUserRegisteredConsumer(consumerDeps),
    await createUserUpdatedConsumer(consumerDeps),
    await createReportSubmittedConsumer(consumerDeps),
    await createReportAssignedConsumer(consumerDeps),
    await createReportStatusChangedConsumer(consumerDeps),
  ];
  log.info('Event consumers started');

  // Background email retry job — every 60 seconds
  let retryInterval = null;
  if (retryEmails) {
    retryInterval = setInterval(async () => {
      try {
        await retryPendingEmails(pool, transporter);
      } catch (err) {
        log.error({ err }, 'Background retry job failed');
      }
    }, 60_000);
    retryInterval.unref(); // don't prevent clean shutdown
  }

  // Auth middleware
  const auth = createAuth({ jwksUri: config.auth.jwksUrl });

  // Create and start app
  const app = createApp({ pool, auth, config });
  const server = await new Promise((resolve, reject) => {
    const s = app.listen(config.port ?? 0, () => resolve(s));
    s.once('error', reject);
  });
  const port = server.address().port;
  log.info({ port }, 'notification-service listening');

  let stopped = false;
  async function stop() {
    if (stopped) return;
    stopped = true;
    log.info('Shutting down...');

    if (retryInterval) clearInterval(retryInterval);
    await new Promise((resolve) => server.close(resolve));
    const stopResource = (resource) => Promise.resolve().then(() => resource.stop?.());
    await Promise.allSettled(consumers.map(stopResource));
    await Promise.allSettled([pool.end(), connection.close()]);
  }

  return { app, server, port, url: `http://127.0.0.1:${port}`, pool, connection, stop };
}

async function main() {
  try {
    const config = loadConfig();
    log.info('Configuration loaded');
    const handle = await start(config);

    const shutdown = async () => {
      await handle.stop();
      process.exit(0);
    };

    process.on('SIGTERM', shutdown);
    process.on('SIGINT', shutdown);
  } catch (error) {
    log.error({ error }, 'Failed to start notification-service');
    process.exit(1);
  }
}

if (require.main === module) {
  main();
}

module.exports = { start };
