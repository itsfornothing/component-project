# Testing Guide for Integration Tests

## Quick Start

This package contains two types of tests:

### 1. Helper Unit Tests (No Docker Required) ⚡

These tests verify the helper functions work correctly without needing Docker containers.

```bash
cd tests/integration
npm run test:quick
```

**Expected Output:**

```
PASS ./helpers.test.js
  Integration Test Helpers
    waitFor
      ✓ resolves when condition returns truthy value
      ✓ throws timeout error when condition never resolves
    startJwksServer
      ✓ starts HTTP server and serves JWKS
      ✓ JWKS endpoint returns valid JSON

Test Suites: 1 passed, 1 total
Tests:       4 passed, 4 total
Time:        ~1.5s
```

### 2. Full Integration Tests (Requires Docker) 🐳

These tests start real PostgreSQL and RabbitMQ containers and verify the complete event chain.

```bash
cd tests/integration
npm test
```

**Or from project root:**

```bash
npm run test:integration
```

**Expected Output:**

```
PASS ./workflow-notification.test.js
  Integration: workflow-service → notification-service event chain
    ✓ Test A: Status change triggers notification to citizen (10s)
    ✓ Test B: Outbox payload validates and has viaAssignment: false (5s)
    ✓ Test C: Duplicate event creates only one notification (3s)
    ✓ Test D: Malformed event goes to DLQ (4s)

Test Suites: 1 passed, 1 total
Tests:       4 passed, 4 total
Time:        ~90s (first run with image pulls: 10+ minutes)
```

## Test Coverage

| Test                  | Description                     | Requirements | Docker? |
| --------------------- | ------------------------------- | ------------ | ------- |
| **Helper Tests**      |                                 |              |         |
| waitFor resolves      | Polling utility works correctly | -            | ❌      |
| waitFor timeout       | Timeout handling works          | -            | ❌      |
| JWKS server starts    | HTTP server serves JWKS         | -            | ❌      |
| JWKS JSON valid       | JWKS format correct             | -            | ❌      |
| **Integration Tests** |                                 |              |         |
| Test A                | Status change → notification    | 27.4         | ✅      |
| Test B                | Producer contract validation    | 25.3         | ✅      |
| Test C                | Idempotency / redelivery        | 25.4         | ✅      |
| Test D                | Dead letter queue routing       | 25.5         | ✅      |

## First-Time Setup

### Prerequisites

- Node.js 20+
- Docker Desktop running
- Sufficient disk space for images (~500MB)

### Docker Images

On first run, Testcontainers will pull:

1. `postgis/postgis:16-3.4-alpine` (~250MB)
2. `rabbitmq:3-management-alpine` (~200MB)

**Tip:** Pre-pull images to speed up first test run:

```bash
docker pull postgis/postgis:16-3.4-alpine
docker pull rabbitmq:3-management-alpine
```

## Troubleshooting

### "Cannot connect to Docker daemon"

**Solution:** Start Docker Desktop

### Tests timeout

**Possible causes:**

- Docker images still downloading (first run)
- Insufficient system resources
- Port conflicts

**Solutions:**

1. Check Docker Desktop is running
2. Wait for image downloads to complete
3. Close other applications using ports 5432, 5672
4. Increase Jest timeout in `jest.config.js`

### "Module not found"

**Solution:** Run from project root or verify parent workspace has dependencies:

```bash
cd /Users/user/Desktop/Class/component-proj
npm install
```

## CI/CD Integration

### GitHub Actions Example

```yaml
name: Integration Tests
on: [push, pull_request]
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v3
      - uses: actions/setup-node@v3
        with:
          node-version: 20
      - run: npm install
      - run: npm run test:integration
```

### Environment Variables

No special environment variables required. All configuration is handled by the test setup.

## Performance

| Metric            | Helper Tests | Integration Tests                 |
| ----------------- | ------------ | --------------------------------- |
| Duration          | ~1.5s        | ~90s (cached images)              |
| Docker required   | No           | Yes                               |
| Containers        | 0            | 2 (Postgres + RabbitMQ)           |
| Databases created | 0            | 2 (workflow_db + notification_db) |
| Services started  | 0            | 2 (workflow + notification)       |

## What Gets Tested

### Real Infrastructure

- ✅ Real PostgreSQL databases
- ✅ Real RabbitMQ message broker
- ✅ Real event publishing and consumption
- ✅ Real HTTP APIs
- ✅ Real JWT authentication

### Not Mocked

- ❌ No database mocks
- ❌ No RabbitMQ mocks
- ❌ No HTTP mocks (except issue-service stub)

## Debugging

### View Container Logs

```bash
# While tests are running (in another terminal)
docker ps  # Find container IDs
docker logs <container-id>
```

### Keep Containers Running

Modify `workflow-notification.test.js`:

```javascript
afterAll(async () => {
  // Comment out cleanup to inspect containers
  // if (infrastructure) await infrastructure.cleanup();
});
```

### Check Database State

```bash
# While containers are running
docker ps  # Find postgres container
docker exec -it <postgres-container> psql -U civiclink -d workflow_db
# Then run SQL queries
```

## Summary

✅ **Quick validation:** `npm run test:quick` (1.5s, no Docker)  
✅ **Full verification:** `npm test` (90s, requires Docker)  
✅ **8 test cases total:** 4 helper + 4 integration  
✅ **Requirements validated:** 27.4, 25.3, 25.4, 25.5
