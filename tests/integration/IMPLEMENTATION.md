# Task 26 Implementation Summary

## Overview

Created a standalone integration test package at `tests/integration/` that verifies the workflow-service → notification-service event chain.

## Package Structure

```
tests/integration/
├── package.json              # Standalone package (not in workspaces)
├── jest.config.js           # Jest configuration with 120s timeout
├── .npmrc                   # npm configuration
├── README.md                # User documentation
├── helpers/
│   ├── testInfrastructure.js  # Docker containers & JWKS server
│   └── startServices.js       # In-process service starters
├── helpers.test.js          # Unit tests for helpers (no Docker needed)
└── workflow-notification.test.js  # Main integration tests

```

## Dependencies

The package is configured to use dependencies from the parent workspace `node_modules`:

- **jest** (^29.7.0) - Test runner
- **testcontainers** (^10.13.2) - Docker container management
- **amqplib** (^0.10.4) - RabbitMQ client
- **pg** (^8.13.1) - PostgreSQL client
- **axios** (^1.7.9) - HTTP client

All dependencies are listed in `package.json` but resolved from `../../node_modules/`.

## Test Infrastructure (`helpers/testInfrastructure.js`)

### `startTestInfrastructure()`

Starts Testcontainers infrastructure:

- **PostgreSQL** (PostGIS 16-3.4-alpine)
  - Creates `workflow_db` and `notification_db` databases
  - User: `civiclink`, Password: `civiclink`
- **RabbitMQ** (3-management-alpine)
  - Loads topology from `../../../rabbitmq/definitions.json`
  - All 15 consumer queues + 5 DLQs pre-configured
- Returns connection details and cleanup function

### `startJwksServer(makeTestKeys)`

Starts a stub HTTP server serving JWKS:

- Uses `makeTestKeys()` from `libs/auth-middleware`
- Exposes `/.well-known/jwks.json` endpoint
- Returns `{ server, jwksUrl, signToken, close }`

### `waitFor(condition, options)`

Polling utility for async verification:

- Default timeout: 10 seconds
- Default interval: 500ms
- Used to wait for notifications to appear

## Service Starters (`helpers/startServices.js`)

### `runMigrations(pool, migrationsDir)`

Applies SQL migrations idempotently:

- Creates `schema_migrations` table
- Runs `.sql` files in lexicographic order
- Skips already-applied migrations

### `startWorkflowService(config)`

Starts workflow-service in-process:

1. Creates pool, connects to RabbitMQ
2. Runs migrations
3. Starts outbox relay
4. Starts 3 consumers (user.registered, user.updated, report.submitted)
5. Creates auth middleware with test JWKS
6. Creates Express app and starts HTTP server
7. Returns `{ pool, connection, relay, consumers, server, port, baseUrl, cleanup }`

### `startNotificationService(config)`

Starts notification-service in-process:

1. Creates pool, connects to RabbitMQ
2. Runs migrations
3. Starts 5 consumers
4. Creates auth middleware
5. Creates Express app and starts HTTP server
6. Returns cleanup function

## Integration Tests (`workflow-notification.test.js`)

### Setup (`beforeAll`)

- Starts all infrastructure
- Starts both services in-process
- Connects to RabbitMQ for direct event publishing
- Total timeout: 120 seconds

### Teardown (`afterAll`)

- Closes RabbitMQ connections
- Cleans up services
- Stops Docker containers

### Helper: `publishEvent(routingKey, data)`

Publishes event envelope directly to RabbitMQ exchange

### Helper: `seedTestData()`

Seeds test state via events:

1. Publishes `user.registered` for citizen
2. Publishes `user.registered` for officer
3. Publishes `report.submitted`
4. Directly inserts assignment into `workflow_db`
5. Updates `report_cache` to `Assigned` status
6. Returns `{ citizenId, officerId, reportId, departmentId }`

### Test A: Status Change Notification Chain (TST-04)

**Purpose:** Verify complete event chain from status change to notification

**Steps:**

1. Seed test data (citizen, officer, report)
2. Officer calls `POST /workflow/reports/:id/status` → `InProgress`
3. Assert 200 response
4. Poll `GET /notifications` for citizen (up to 10s)
5. Assert `report.status_changed` notification exists

**Validates:** Requirements 27.4 (end-to-end chain)

### Test B: Producer Contract Validation

**Purpose:** Verify outbox payload schema compliance

**Steps:**

1. Seed test data
2. Officer changes status to `InProgress`
3. Wait for outbox write
4. Query outbox for `report.status_changed` event
5. Assert `viaAssignment: false` in payload
6. Validate payload against JSON schema

**Validates:** Requirements 25.3 (producer contract)

### Test C: Idempotency / Redelivery

**Purpose:** Verify duplicate event handling

**Steps:**

1. Seed test data
2. Create event envelope with fixed `eventId`
3. Publish same envelope twice to RabbitMQ
4. Wait for processing
5. Assert only one notification row exists for that `eventId`

**Validates:** Requirements 25.4 (idempotency via `processed_events`)

### Test D: Dead Letter Queue

**Purpose:** Verify malformed event routing

**Steps:**

1. Create malformed envelope (missing required fields)
2. Publish to `notification-service.report.status_changed`
3. Wait for DLQ routing
4. Assert message appears in `notification-service.dlq`
5. Assert no notification row was created

**Validates:** Requirements 25.5 (DLQ for invalid messages)

## Helper Unit Tests (`helpers.test.js`)

Fast tests that don't require Docker:

### `waitFor` tests

- Resolves when condition returns truthy
- Throws timeout error when condition never resolves

### `startJwksServer` tests

- Starts HTTP server and serves JWKS
- Returns valid JWKS JSON with RSA keys
- Can sign JWT tokens

**Run with:** `npm run test:quick`

## Running Tests

### Quick verification (no Docker):

```bash
cd tests/integration
npm run test:quick
```

### Full integration tests (requires Docker):

```bash
# From project root
npm run test:integration

# Or from tests/integration
npm test

# Or just the integration suite
npm run test:integration
```

## Notes

1. **First run:** Testcontainers will pull Docker images (several minutes)
2. **Dependencies:** Uses parent workspace `node_modules` - no local `npm install` needed
3. **Timeouts:** 120 seconds per test suite, 30 seconds per test
4. **In-process services:** Uses `createApp()` exports, not Docker Compose
5. **Real events:** Tests publish real RabbitMQ events, no mocking
6. **Real databases:** Each service has its own PostgreSQL database

## Acceptance Criteria

✅ **Package setup:** Standalone package with correct dependencies  
✅ **Test infrastructure:** Testcontainers Postgres + RabbitMQ + stub JWKS  
✅ **Test setup:** Seeds via events, direct DB for assignment  
✅ **Test A:** Status change → notification chain verified  
✅ **Test B:** Outbox payload validates, `viaAssignment: false`  
✅ **Test C:** Duplicate event creates only one notification  
✅ **Test D:** Malformed event goes to DLQ  
✅ **Requirements:** 27.4, 25.3–25.5 satisfied

## Verification

```bash
# Verify test structure
cd tests/integration && node -e "
  console.log('✓ Test files:', require('fs').readdirSync('.').filter(f => f.endsWith('.js')));
  console.log('✓ Helpers:', require('fs').readdirSync('./helpers'));
  console.log('✓ makeTestKeys:', !!require('../../libs/auth-middleware/test-utils/makeTestKeys').makeTestKeys);
"

# Run helper tests
npm run test:quick

# Run full integration tests (requires Docker)
npm test
```
