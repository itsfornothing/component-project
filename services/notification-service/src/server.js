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

async function main() {
  try {
    const config = loadConfig();
    log.info('Configuration loaded');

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
    const consumers = [
      await createUserRegisteredConsumer({ pool, connection }),
      await createUserUpdatedConsumer({ pool, connection }),
      await createReportSubmittedConsumer({ pool, connection }),
      await createReportAssignedConsumer({ pool, connection }),
      await createReportStatusChangedConsumer({ pool, connection }),
    ];
    log.info('Event consumers started');

    // Background email retry job — every 60 seconds
    const retryInterval = setInterval(async () => {
      try {
        await retryPendingEmails(pool);
      } catch (err) {
        log.error({ err }, 'Background retry job failed');
      }
    }, 60_000);
    retryInterval.unref(); // don't prevent clean shutdown

    // Auth middleware
    const auth = createAuth({ jwksUri: config.auth.jwksUrl });

    // Create and start app
    const app = createApp({ pool, auth, config });

    const server = app.listen(config.port, () => {
      log.info({ port: config.port }, 'notification-service listening');
    });

    // Graceful shutdown
    let shuttingDown = false;
    const shutdown = async () => {
      if (shuttingDown) return;
      shuttingDown = true;
      log.info('Shutting down...');

      clearInterval(retryInterval);
      await new Promise((resolve) => server.close(resolve));
      const stop = (resource) => Promise.resolve().then(() => resource.stop?.());
      await Promise.allSettled(consumers.map(stop));
      await Promise.allSettled([pool.end(), connection.close()]);
      process.exit(0);
    };

    process.on('SIGTERM', shutdown);
    process.on('SIGINT', shutdown);
  } catch (error) {
    log.error({ error }, 'Failed to start notification-service');
    process.exit(1);
  }
}

main();
