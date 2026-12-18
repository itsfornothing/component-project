'use strict';

const { Pool } = require('pg');
const amqp = require('amqplib');
const path = require('path');
const { logger, connectWithBackoff, runMigrations } = require('@civic-link/service-kit');
const { startRelay } = require('@civic-link/event-contracts');
const { createAuth } = require('@civic-link/auth-middleware');
const { loadConfig } = require('./config');
const { createApp } = require('./app');
const { ensureKeyPair, seedAdmin } = require('./services/auth.service');
const { loadKeys } = require('./services/token.service');

const log = logger('auth-service');

async function main() {
  try {
    // Load configuration
    const config = loadConfig();
    log.info('Configuration loaded');

    // Ensure JWT key pair exists
    ensureKeyPair(config.jwt.privateKeyPath, config.jwt.publicKeyPath);

    // Load keys for signing tokens
    const keys = loadKeys(config.jwt.privateKeyPath, config.jwt.publicKeyPath);
    log.info({ kid: keys.kid }, 'JWT key pair ready');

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

    // Seed admin user
    await seedAdmin(pool, config.admin.email, config.admin.password);

    // Connect to RabbitMQ
    const connection = await connectWithBackoff(async () => {
      const conn = await amqp.connect(config.rabbitmq.url);
      log.info('Connected to RabbitMQ');
      return conn;
    });

    // Start outbox relay
    startRelay({
      pool,
      connection,
      serviceName: 'auth-service',
    });
    log.info('Outbox relay started');

    // Create auth middleware
    const auth = createAuth({ jwksUri: config.jwt.jwksUrl });

    // Create Express app
    const app = createApp({ pool, auth, config, keys });

    // Start server
    const server = app.listen(config.port, () => {
      log.info({ port: config.port }, 'Server listening');
    });

    // Graceful shutdown
    const shutdown = async () => {
      log.info('Shutting down...');
      server.close();
      await pool.end();
      await connection.close();
      process.exit(0);
    };

    process.on('SIGTERM', shutdown);
    process.on('SIGINT', shutdown);
  } catch (error) {
    log.error({ error }, 'Failed to start server');
    process.exit(1);
  }
}

main();
