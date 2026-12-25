# Integration Tests

This package contains standalone integration tests that verify the workflow-service → notification-service event chain.

## Overview

These tests verify the complete event-driven workflow:

1. Status changes in workflow-service trigger events
2. Events are published to RabbitMQ
3. Notification-service consumes events and creates notifications
4. The full chain works end-to-end

## Requirements

- Docker (for Testcontainers - will pull images on first run)
- Node.js 20+
- Dependencies are shared from parent workspace `node_modules`

## Running Tests

### Quick Helper Tests (no Docker required)

```bash
npm run test:quick
```

### Full Integration Tests (requires Docker)

From the project root:

```bash
npm run test:integration
```

Or from this directory:

```bash
npm test
```

Or run just the integration test suite:

```bash
npm run test:integration
```

**Note:** The first run will pull Docker images (postgis/postgis and rabbitmq), which may take several minutes.

## Dependencies

This package uses dependencies from the parent workspace `node_modules`. You don't need to run `npm install` in this directory unless you want local copies of the dependencies.

Required packages (available from parent):

- `jest` - Test runner
- `testcontainers` - Docker container management
- `amqplib` - RabbitMQ client
- `pg` - PostgreSQL client
- `axios` - HTTP client

## Test Coverage

### Test A: Status Change Notification Chain (TST-04)

- Officer updates report status to InProgress
- Verifies notification is created for citizen
- Tests the complete workflow → notification chain
- **Validates: Requirements 27.4** (end-to-end event chain)

### Test B: Producer Contract Validation

- Verifies outbox payload validates against schema
- Confirms `viaAssignment: false` for officer-initiated status changes
- **Validates: Requirements 25.3** (producer contract compliance)

### Test C: Idempotency / Redelivery

- Publishes same event twice
- Verifies only one notification is created
- Tests duplicate event handling
- **Validates: Requirements 25.4** (idempotency)

### Test D: Dead Letter Queue

- Publishes malformed event
- Verifies it goes to DLQ
- Confirms no notification is created for invalid events
- **Validates: Requirements 25.5** (DLQ routing for invalid messages)

## Infrastructure

Tests use Testcontainers to start:

- PostgreSQL (PostGIS) for service databases (`workflow_db` and `notification_db`)
- RabbitMQ with predefined topology from `rabbitmq/definitions.json`
- Stub JWKS HTTP server for JWT verification (using `makeTestKeys()`)

Services are started in-process using their `createApp()` exports from:

- `services/workflow-service/src/app.js`
- `services/notification-service/src/app.js`

## Timeout

Tests have a 2-minute timeout to allow for container startup, image pulling, and event processing.

## Test Data Setup

Each test:

1. Seeds users via `user.registered` events (citizen and officer)
2. Seeds a report via `report.submitted` event
3. Directly inserts assignment data to reach `Assigned` state
4. Then executes the specific test scenario

This approach tests real event consumption and processing rather than mocking.
