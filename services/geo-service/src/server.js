'use strict';

const { Pool } = require('pg');
const path = require('path');
const { logger, connectWithBackoff, runMigrations } = require('@civic-link/service-kit');
const { createAuth } = require('@civic-link/auth-middleware');
const { consume } = require('@civic-link/event-contracts');
const { loadConfig } = require('./config');
const { createApp } = require('./app');
const { handleReportSubmitted } = require('./consumers/reportSubmitted.handler');
const { handleReportStatusChanged } = require('./consumers/reportStatusChanged.handler');

const log = logger('geo-service');

async function main() {
  try {
    const config = loadConfig();
    log.info('Configuration loaded');
    log.info({ bbox: config.bbox }, 'Service area bbox');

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

    // Set up auth middleware
    const auth = createAuth({ jwksUri: config.auth.jwksUrl });

    // Create and start app
    const app = createApp({ pool, bbox: config.bbox, config, auth });

    const server = app.listen(config.port, () => {
      log.info({ port: config.port }, 'geo-service listening');
    });

    // Connect to RabbitMQ and start consumers
    let amqpConnection;
    try {
      const amqplib = require('amqplib');
      amqpConnection = await connectWithBackoff(async () => {
        const conn = await amqplib.connect(config.rabbitmq.url);
        log.info('Connected to RabbitMQ');
        return conn;
      });

      await consume({
        connection: amqpConnection,
        service: 'geo-service',
        routingKey: 'report.submitted',
        handler: (envelope) => handleReportSubmitted({ pool, envelope }),
      });
      log.info('Consumer started: report.submitted');

      await consume({
        connection: amqpConnection,
        service: 'geo-service',
        routingKey: 'report.status_changed',
        handler: (envelope) => handleReportStatusChanged({ pool, envelope }),
      });
      log.info('Consumer started: report.status_changed');
    } catch (mqError) {
      log.error({ error: mqError }, 'Failed to connect to RabbitMQ — consumers not started');
    }

    // Graceful shutdown
    let shuttingDown = false;
    const shutdown = async () => {
      if (shuttingDown) return;
      shuttingDown = true;
      log.info('Shutting down...');
      await new Promise((resolve) => server.close(resolve));
      if (amqpConnection) {
        try {
          await amqpConnection.close();
        } catch (_e) {
          // ignore
        }
      }
      await pool.end();
      process.exit(0);
    };

    process.on('SIGTERM', shutdown);
    process.on('SIGINT', shutdown);
  } catch (error) {
    log.error({ error }, 'Failed to start geo-service');
    process.exit(1);
  }
}

main();
