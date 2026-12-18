'use strict';

const { Pool } = require('pg');
const amqp = require('amqplib');
const path = require('path');
const { logger, connectWithBackoff, runMigrations } = require('@civic-link/service-kit');
const { startRelay } = require('@civic-link/event-contracts');
const { createAuth } = require('@civic-link/auth-middleware');
const { loadConfig } = require('./config');
const { createApp } = require('./app');
const { createUserRegisteredConsumer } = require('./events/consumers/userRegistered.consumer');
const { createUserUpdatedConsumer } = require('./events/consumers/userUpdated.consumer');
const { createReportSubmittedConsumer } = require('./events/consumers/reportSubmitted.consumer');

const log = logger('workflow-service');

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

    // Start outbox relay
    const relay = await startRelay({ pool, connection, serviceName: 'workflow-service' });
    log.info('Outbox relay started');

    // Start event consumers
    const consumers = [
      await createUserRegisteredConsumer({ pool, connection }),
      await createUserUpdatedConsumer({ pool, connection }),
      await createReportSubmittedConsumer({ pool, connection }),
    ];
    log.info('Event consumers started');

    // Auth middleware
    const auth = createAuth({ jwksUri: config.auth.jwksUrl });

    // Create and start app
    const app = createApp({ pool, auth, config });

    const server = app.listen(config.port, () => {
      log.info({ port: config.port }, 'workflow-service listening');
    });

    // Graceful shutdown
    let shuttingDown = false;
    const shutdown = async () => {
      if (shuttingDown) return;
      shuttingDown = true;
      log.info('Shutting down...');

      await new Promise((resolve) => server.close(resolve));
      const stop = (resource) => Promise.resolve().then(() => resource.stop?.());
      await Promise.allSettled([stop(relay), ...consumers.map(stop)]);
      await Promise.allSettled([pool.end(), connection.close()]);
      process.exit(0);
    };

    process.on('SIGTERM', shutdown);
    process.on('SIGINT', shutdown);
  } catch (error) {
    log.error({ error }, 'Failed to start workflow-service');
    process.exit(1);
  }
}

main();
