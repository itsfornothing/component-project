'use strict';

/**
 * CivicLink integration tests (TST-04 chain + producer contract + redelivery
 * + DLQ). These tests use Testcontainers for Postgres and RabbitMQ, start the
 * workflow and notification services in-process, and publish real events.
 *
 * Run with: npm run test:integration
 */

const http = require('http');
const path = require('path');
const crypto = require('crypto');
const { GenericContainer, Wait } = require('testcontainers');
const amqp = require('amqplib');
const { Client } = require('pg');
const axios = require('axios');

const { makeTestKeys } = require('@civic-link/auth-middleware/test-utils');
const { validate } = require('@civic-link/event-contracts');
const { start: startWorkflow } = require('../../services/workflow-service/src/server');
const { start: startNotification } = require('../../services/notification-service/src/server');

process.env.TESTCONTAINERS_RYUK_DISABLED = process.env.TESTCONTAINERS_RYUK_DISABLED || 'true';
process.env.SERVICE_NAME = 'workflow-service';

const DEFINITIONS_PATH = path.join(__dirname, '../../rabbitmq/definitions.json');

const testKeys = makeTestKeys();

let postgres;
let rabbitmq;
let jwksServer;
let jwksUrl;
let workflow;
let notification;
let adminPool;
let amqpConnection;
let amqpChannel;
let workflowDbUrl;
let notificationDbUrl;
let rabbitUrl;

const citizenId = crypto.randomUUID();
const officerId = crypto.randomUUID();
const adminId = crypto.randomUUID();
const departmentId = crypto.randomUUID();
const reportId = crypto.randomUUID();

let citizenToken;
let officerToken;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitFor(fn, { timeout = 10000, interval = 100 } = {}) {
  const deadline = Date.now() + timeout;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const value = await fn();
      if (value) return value;
    } catch (err) {
      lastError = err;
    }
    await sleep(interval);
  }
  throw lastError || new Error('Timed out waiting for condition');
}

function envelope(eventType, data, { eventId = crypto.randomUUID(), occurredAt } = {}) {
  return {
    eventId,
    eventType,
    version: 1,
    occurredAt: occurredAt || new Date().toISOString(),
    producer: 'integration-test',
    data,
  };
}

async function publish(envelopeObject) {
  amqpChannel.publish(
    'civiclink.events',
    envelopeObject.eventType,
    Buffer.from(JSON.stringify(envelopeObject)),
    { persistent: true }
  );
}

async function createDatabase(name) {
  await adminPool.query(`CREATE DATABASE ${name}`);
}

beforeAll(async () => {
  // --- Postgres ---------------------------------------------------------
  postgres = await new GenericContainer('postgres:16-alpine')
    .withEnvironment({
      POSTGRES_USER: 'test',
      POSTGRES_PASSWORD: 'test',
      POSTGRES_DB: 'postgres',
    })
    .withExposedPorts(5432)
    .withWaitStrategy(Wait.forLogMessage('database system is ready to accept connections', 2))
    .start();

  const pgHost = postgres.getHost();
  const pgPort = postgres.getMappedPort(5432);
  adminPool = new Client({
    connectionString: `postgres://test:test@${pgHost}:${pgPort}/postgres`,
  });
  await adminPool.connect();
  await createDatabase('workflow_db');
  await createDatabase('notification_db');
  workflowDbUrl = `postgres://test:test@${pgHost}:${pgPort}/workflow_db`;
  notificationDbUrl = `postgres://test:test@${pgHost}:${pgPort}/notification_db`;

  // --- RabbitMQ ---------------------------------------------------------
  rabbitmq = await new GenericContainer('rabbitmq:3-management-alpine')
    .withEnvironment({
      RABBITMQ_DEFAULT_USER: 'test',
      RABBITMQ_DEFAULT_PASS: 'test',
    })
    .withCopyFilesToContainer([
      {
        source: DEFINITIONS_PATH,
        target: '/etc/rabbitmq/definitions.json',
        mode: 0o644,
      },
    ])
    .withExposedPorts(5672)
    .withWaitStrategy(Wait.forLogMessage(/Server startup complete/, 1).withStartupTimeout(120000))
    .start();

  // Definitions may replace the bootstrap user; make sure test/test has
  // permissions on the default vhost before connecting.
  await rabbitmq.exec(['rabbitmqctl', 'add_user', 'test', 'test']).catch(() => undefined);
  await rabbitmq
    .exec(['rabbitmqctl', 'set_permissions', '-p', '/', 'test', '.*', '.*', '.*'])
    .catch(() => undefined);

  rabbitUrl = `amqp://test:test@${rabbitmq.getHost()}:${rabbitmq.getMappedPort(5672)}`;

  // --- JWKS stub --------------------------------------------------------
  jwksServer = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(testKeys.jwks));
  });
  await new Promise((resolve) => jwksServer.listen(0, '127.0.0.1', resolve));
  jwksUrl = `http://127.0.0.1:${jwksServer.address().port}/.well-known/jwks.json`;

  citizenToken = testKeys.signToken(
    { sub: citizenId, role: 'citizen', departmentId: null },
    { expiresIn: '1h' }
  );
  officerToken = testKeys.signToken(
    { sub: officerId, role: 'officer', departmentId },
    { expiresIn: '1h' }
  );

  // --- Services in-process ---------------------------------------------
  workflow = await startWorkflow({
    database: { url: workflowDbUrl },
    port: 0,
    rabbitmq: { url: rabbitUrl },
    auth: { jwksUrl },
    issueServiceUrl: 'http://127.0.0.1:1',
  });

  notification = await startNotification(
    {
      database: { url: notificationDbUrl },
      port: 0,
      rabbitmq: { url: rabbitUrl },
      auth: { jwksUrl },
      smtp: { host: '127.0.0.1', port: 1, from: 'no-reply@civiclink.local' },
    },
    { transporter: { sendMail: async () => ({ accepted: [] }) }, retryEmails: false }
  );

  // --- AMQP publisher ---------------------------------------------------
  amqpConnection = await amqp.connect(rabbitUrl);
  amqpChannel = await amqpConnection.createChannel();
  await amqpChannel.assertExchange('civiclink.events', 'topic', { durable: true });

  // --- Seed state through real events ----------------------------------
  const registeredAt = new Date(Date.now() - 60_000).toISOString();
  await publish(
    envelope(
      'user.registered',
      {
        userId: citizenId,
        email: 'citizen@example.com',
        fullName: 'Citizen One',
        role: 'citizen',
        departmentId: null,
      },
      { occurredAt: registeredAt }
    )
  );
  await publish(
    envelope(
      'user.registered',
      {
        userId: officerId,
        email: 'officer@example.com',
        fullName: 'Officer One',
        role: 'officer',
        departmentId,
      },
      { occurredAt: registeredAt }
    )
  );

  await waitFor(async () => {
    const { rows } = await workflow.pool.query('SELECT 1 FROM officers WHERE user_id = $1', [
      officerId,
    ]);
    return rows.length > 0;
  });

  await publish(
    envelope('report.submitted', {
      reportId,
      citizenId,
      category: 'Roads',
      title: 'Integration test report',
      latitude: 51.5,
      longitude: -0.1,
      addressText: '1 Test Street',
      createdAt: new Date().toISOString(),
    })
  );

  await waitFor(async () => {
    const { rows } = await workflow.pool.query('SELECT 1 FROM report_cache WHERE report_id = $1', [
      reportId,
    ]);
    return rows.length > 0;
  });

  // Reach Assigned directly in workflow_db (the assignment API requires the
  // issue-service, which is intentionally not part of this focused test).
  await workflow.pool.query(
    `INSERT INTO assignments (report_id, department_id, officer_id, assigned_by)
     VALUES ($1, $2, $3, $4)`,
    [reportId, departmentId, officerId, adminId]
  );
  await workflow.pool.query(
    `UPDATE report_cache SET status = 'Assigned', department_id = $2 WHERE report_id = $1`,
    [reportId, departmentId]
  );
});

afterAll(async () => {
  if (amqpChannel) await amqpChannel.close().catch(() => undefined);
  if (amqpConnection) await amqpConnection.close().catch(() => undefined);
  if (workflow) await workflow.stop().catch(() => undefined);
  if (notification) await notification.stop().catch(() => undefined);
  if (jwksServer) await new Promise((resolve) => jwksServer.close(resolve));
  if (adminPool) await adminPool.end().catch(() => undefined);
  if (rabbitmq) await rabbitmq.stop().catch(() => undefined);
  if (postgres) await postgres.stop().catch(() => undefined);
});

describe('CivicLink integration', () => {
  test('Test A (TST-04): officer status change produces a citizen notification', async () => {
    const res = await axios.post(
      `${workflow.url}/workflow/reports/${reportId}/status`,
      { toStatus: 'InProgress', note: null },
      { headers: { Authorization: `Bearer ${officerToken}` } }
    );
    expect(res.status).toBe(200);
    expect(res.data.to_status).toBe('InProgress');

    const notificationRow = await waitFor(async () => {
      const list = await axios.get(`${notification.url}/notifications`, {
        headers: { Authorization: `Bearer ${citizenToken}` },
        params: { page: 1, limit: 50 },
      });
      return list.data.notifications.find(
        (n) =>
          n.type === 'report.status_changed' &&
          n.report_id === reportId &&
          n.recipient_user_id === citizenId
      );
    });

    expect(notificationRow.body).toContain('InProgress');
  });

  test('Test B (producer contract): outbox payload validates and viaAssignment is false', async () => {
    const { rows } = await workflow.pool.query(
      `SELECT payload FROM outbox
       WHERE routing_key = 'report.status_changed'
         AND payload->'data'->>'reportId' = $1
       ORDER BY id DESC LIMIT 1`,
      [reportId]
    );
    expect(rows).toHaveLength(1);

    const payload = rows[0].payload;
    expect(() => validate('report.status_changed', payload.data)).not.toThrow();
    expect(payload.data.viaAssignment).toBe(false);
    expect(payload.data.fromStatus).toBe('Assigned');
    expect(payload.data.toStatus).toBe('InProgress');
  });

  test('Test C (redelivery): publishing the same envelope twice creates one notification', async () => {
    const redeliveryReportId = crypto.randomUUID();
    const redeliveryCitizenId = crypto.randomUUID();
    const eventId = crypto.randomUUID();
    const duplicate = envelope(
      'report.status_changed',
      {
        reportId: redeliveryReportId,
        citizenId: redeliveryCitizenId,
        fromStatus: 'Assigned',
        toStatus: 'InProgress',
        changedBy: officerId,
        note: null,
        viaAssignment: false,
      },
      { eventId }
    );

    await publish(duplicate);
    await publish(duplicate);

    await waitFor(async () => {
      const { rows } = await notification.pool.query(
        'SELECT 1 FROM processed_events WHERE event_id = $1',
        [eventId]
      );
      return rows.length > 0;
    });

    // Give the second delivery a moment to be acked as a duplicate.
    await sleep(1000);

    const { rows } = await notification.pool.query(
      'SELECT COUNT(*)::int AS count FROM notifications WHERE event_id = $1 AND recipient_user_id = $2',
      [eventId, redeliveryCitizenId]
    );
    expect(rows[0].count).toBe(1);
  });

  test('Test D (DLQ): a malformed envelope lands in notification-service.dlq without running the handler', async () => {
    const eventId = crypto.randomUUID();
    const malformed = {
      eventId,
      eventType: 'report.status_changed',
      // Missing required envelope fields (version/occurredAt/producer/data)
    };

    await publish(malformed);

    const dlqMessage = await waitFor(
      async () => {
        const msg = await amqpChannel.get('notification-service.dlq', { noAck: true });
        return msg || null;
      },
      { timeout: 10000 }
    );

    expect(dlqMessage).toBeTruthy();

    const processed = await notification.pool.query(
      'SELECT COUNT(*)::int AS count FROM processed_events WHERE event_id = $1',
      [eventId]
    );
    const notifications = await notification.pool.query(
      'SELECT COUNT(*)::int AS count FROM notifications WHERE event_id = $1',
      [eventId]
    );
    expect(processed.rows[0].count).toBe(0);
    expect(notifications.rows[0].count).toBe(0);
  });
});
