# E2E Tests Implementation Summary

## Overview

This package implements comprehensive end-to-end tests for the CivicLink system, validating Requirements 27.5, 27.6, and 30.4.

## Package Structure

```
tests/e2e/
├── helpers/
│   ├── image.js          # In-memory PNG generator
│   ├── mailpit.js        # Mailpit API client
│   └── waitFor.js        # Eventual consistency polling utility
├── primary-scenario.test.js   # 11-step primary scenario
├── resilience.test.js         # Service restart resilience test
├── helpers.test.js            # Unit tests for helpers
├── check-ready.js             # Service readiness checker
├── jest.config.js             # Jest configuration
├── package.json               # Dependencies and scripts
└── README.md                  # Usage documentation
```

## Implementation Details

### Helpers

#### `waitFor(fn, options)`

**Location:** `helpers/waitFor.js`

Polls an async function until it returns a truthy value or times out. This is essential for testing eventual consistency in a distributed system.

**Features:**

- Configurable timeout (default: 15 seconds)
- Configurable polling interval (default: 1 second)
- Swallows errors during polling and continues
- Returns the truthy value from the function when successful

**Use cases:**

- Waiting for events to be processed across services
- Waiting for officer records to propagate via RabbitMQ
- Waiting for notifications to appear after report actions
- Waiting for analytics to reflect new data

#### `MailpitClient`

**Location:** `helpers/mailpit.js`

Client for interacting with the Mailpit API (http://localhost:8025/api/v1).

**Methods:**

- `getMessages()` - Fetch all messages
- `getMessage(id)` - Fetch specific message by ID
- `getMessagesByRecipient(email)` - Filter messages by recipient
- `getMessagesBySubject(subject)` - Filter messages by subject (partial match)
- `deleteAllMessages()` - Clear all messages
- `waitForMessage(predicate, timeout, interval)` - Poll until a matching message arrives

**Use cases:**

- Verifying welcome emails after registration
- Verifying report submission confirmation emails
- Verifying assignment notification emails
- Validating email templates and content

#### `generateSmallPNG()`

**Location:** `helpers/image.js`

Generates a minimal valid 10×10 PNG image entirely in-memory, with no file I/O required.

**Technical details:**

- Returns a Buffer containing a complete PNG file
- Size: ~100 bytes
- Format: 10×10 red square (RGB)
- Includes proper PNG signature, IHDR, IDAT, and IEND chunks
- Deterministic output (same bytes every time)

**Use cases:**

- Uploading photos in multipart form data requests
- Testing photo validation and processing
- Testing EXIF metadata stripping

### Primary Scenario Test

**File:** `primary-scenario.test.js`  
**Requirements:** 27.5, 30.4

Implements an 11-step end-to-end user journey that exercises the entire system:

#### Step 1: Admin Login

- Uses seeded credentials from .env.example (`admin@civiclink.local` / `Admin1234!`)
- Validates JWT token is returned
- Stores token for subsequent requests

#### Step 2: Read Departments

- Admin fetches department list via GET /api/departments
- Validates Roads department exists
- Extracts department ID for later use

#### Step 3: Create Officer and Wait for Propagation

- Admin creates a new officer user in the Roads department
- Officer logs in to get their JWT token
- **Crucial wait:** Polls GET /api/workflow/queue as the officer for up to 15 seconds
- This validates the officer record propagated from auth-service to workflow-service via RabbitMQ events
- Demonstrates asynchronous user data synchronization

#### Step 4: Citizen Registration

- New citizen registers with unique timestamped email
- Citizen logs in to get JWT token
- **Email validation:** Waits for welcome email to appear in Mailpit
- Demonstrates user lifecycle events reaching notification-service

#### Step 5: Report Submission

- Citizen submits report with generated PNG photo
- Report includes title, description, category, and coordinates
- Validates report is created with status `Submitted`
- **Photo validation:** Photo is successfully uploaded via multipart form data
- **Email validation:** Confirmation email appears in Mailpit
- Demonstrates report submission flow, photo handling, and event publishing

#### Step 6: Report Assignment

- Admin assigns report to Roads department and specific officer
- **Retry logic:** Retries up to 15 seconds if 422 (officer may still be syncing)
- **Notification validation:** Both officer and citizen receive notifications
- Uses `waitFor` to poll notifications endpoint until assignment notifications appear
- Demonstrates assignment flow, notification fan-out, and cross-service consistency

#### Step 7: Status Transitions

- Officer transitions report to `InProgress` with note
- Officer transitions report to `Resolved` with resolution note
- **Notification validation:** Citizen receives Resolved notification
- **Status validation:** GET /api/reports/:id confirms status is `Resolved`
- Demonstrates state machine, history tracking, and citizen notification

#### Step 8: Authorization Check

- Citizen attempts to change report status via POST /api/workflow/reports/:id/status
- Validates 403 response (citizens cannot change status)
- Demonstrates role-based access control

#### Step 9: Analytics Summary

- Admin fetches GET /api/analytics/summary
- **Wait for analytics:** Polls until at least 1 resolved report appears
- Validates analytics service has processed events
- Demonstrates event-driven read model and eventual consistency

#### Step 10: PDF Export

- Admin fetches GET /api/analytics/export?format=pdf
- Validates response is non-empty
- **Magic byte validation:** Confirms response starts with `%PDF`
- Demonstrates PDF generation with PDFKit

#### Step 11: Excel Export

- Admin fetches GET /api/analytics/export?format=xlsx
- Validates response is non-empty
- **Magic byte validation:** Confirms response starts with `PK` (ZIP signature)
- Demonstrates Excel generation with ExcelJS

### Resilience Test

**File:** `resilience.test.js`  
**Requirements:** 27.6

Validates the system's ability to recover from transient service failures through eventual consistency.

#### Test Flow:

1. **Setup:** Register and login as citizen
2. **Failure injection:** Stop notification-service using `docker compose stop`
3. **Operation during failure:** Citizen submits report → 201 success
4. **Recovery:** Start notification-service using `docker compose start`
5. **Eventual consistency:** Wait up to 60 seconds for notification to appear

#### Key Validations:

- Report submission succeeds even when notification-service is down
- Event is queued in RabbitMQ during downtime
- When service restarts, it consumes pending events
- Notification eventually appears without manual intervention
- Demonstrates at-least-once delivery and idempotent event processing

#### Technical Details:

- Uses Node's `child_process.execSync` to control Docker Compose
- Waits for service health check before resuming
- Extended 60-second timeout accounts for startup time
- Cleans up by ensuring notification-service is running in `afterAll`

### Service Readiness Checker

**File:** `check-ready.js`

Script that validates all required services are running and healthy before executing tests.

**Checks:**

- API Gateway (localhost:8080)
- Auth Service (localhost:3001)
- Issue Service (localhost:3002)
- Geo Service (localhost:3003)
- Workflow Service (localhost:3004)
- Notification Service (localhost:3005)
- Analytics Service (localhost:3006)
- Mailpit (localhost:8025)

**Usage:**

- Automatically run before test suites via `npm test`
- Can be run standalone: `npm run check-ready`
- Exits with code 1 if any service is unreachable

### Unit Tests for Helpers

**File:** `helpers.test.js`

Validates that helper functions work correctly in isolation before using them in E2E tests.

**Coverage:**

- `waitFor` resolves when condition becomes true
- `waitFor` throws on timeout
- `waitFor` continues polling despite errors
- `generateSmallPNG` produces valid PNG with correct magic bytes
- `generateSmallPNG` produces consistent output
- `MailpitClient` configures correctly

## Configuration

### Test Timeout

- Jest test timeout: 120 seconds (configured in `jest.config.js`)
- Allows time for service startup, event propagation, and async operations

### Service URLs

- Gateway: `http://localhost:8080` (single entry point for all API calls)
- Mailpit API: `http://localhost:8025/api/v1`
- Individual services: `http://localhost:300X/health` (for readiness checks only)

### Credentials

- Admin: `admin@civiclink.local` / `Admin1234!` (from .env.example)
- Generated users: Timestamped unique emails to avoid conflicts

## Running the Tests

### Prerequisites

```bash
# From project root
docker compose up --build
```

All services must be healthy before tests run. The `check-ready` script validates this.

### Execute Tests

```bash
# From project root
npm run test:e2e

# Or from tests/e2e directory
npm test                # All tests
npm run test:primary    # Primary scenario only
npm run test:resilience # Resilience test only
npm run test:helpers    # Helper unit tests only
```

### Test Execution Order

Tests run sequentially (`--runInBand`) to:

- Avoid race conditions on shared resources
- Ensure predictable state between tests
- Allow resilience test to safely stop/start services

## Acceptance Criteria Validation

### Requirement 27.5 (Primary Scenario)

✓ All 11 steps execute successfully  
✓ Admin authentication with seeded credentials  
✓ Department management and officer creation  
✓ Officer record propagation via events (15s wait)  
✓ Citizen registration with email confirmation  
✓ Report submission with photo upload  
✓ Mailpit email validation  
✓ Report assignment with retry logic  
✓ Notification delivery to multiple recipients  
✓ State machine transitions  
✓ Authorization enforcement  
✓ Analytics event processing  
✓ PDF export with magic byte validation  
✓ Excel export with magic byte validation

### Requirement 27.6 (Resilience)

✓ Report submission succeeds during notification-service downtime  
✓ Service restart without data loss  
✓ Notification appears within 60s after restart  
✓ Demonstrates eventual consistency

### Requirement 30.4 (Testability)

✓ Standalone test package with own dependencies  
✓ No coupling to parent workspace packages  
✓ Clear documentation and usage instructions  
✓ Helper utilities for common patterns  
✓ Validation script for environment readiness

## Design Decisions

### Why standalone package?

- Isolates E2E dependencies from application code
- Allows different version constraints
- Can be run independently without building the entire workspace
- Clear separation of concerns

### Why axios over fetch?

- Form-data support for multipart uploads
- Interceptor support for future enhancements
- Cleaner timeout configuration
- Consistent error handling

### Why generate PNG in-memory?

- No file I/O required
- Tests are faster
- No cleanup needed
- Deterministic output
- Portable across environments

### Why Mailpit client?

- Email verification is crucial for notification-service validation
- Cleaner test code than raw HTTP calls
- Reusable across test suites
- Encapsulates API details

### Why waitFor utility?

- Eventual consistency is fundamental to the architecture
- Many operations require polling for completion
- Cleaner test code than nested setTimeout loops
- Configurable timeouts for different scenarios
- Error swallowing prevents flaky tests

## Future Enhancements

Potential additions (not required for task completion):

- **Load testing:** Concurrent user scenarios
- **Failure injection:** Network partitions, slow services
- **Data validation:** Schema validation of all responses
- **Screenshot capture:** On test failure for debugging
- **Test data cleanup:** Automated teardown of created resources
- **Parallel execution:** Split tests for faster feedback
- **CI integration:** GitHub Actions workflow example
- **Performance metrics:** Response time tracking
- **OpenAPI contract testing:** Validate responses match spec

## Troubleshooting

### Services not ready

```bash
# Check service status
docker compose ps

# View service logs
docker compose logs auth-service
docker compose logs notification-service

# Restart all services
docker compose down && docker compose up --build
```

### Tests timing out

- Increase `testTimeout` in jest.config.js
- Increase `timeout` parameter in waitFor calls
- Check service logs for errors
- Verify RabbitMQ is processing messages

### Email not appearing in Mailpit

- Check notification-service logs
- Verify Mailpit is running: http://localhost:8025
- Check SMTP configuration in .env
- Verify user_contacts table is populated

### Officer not appearing in queue

- Check workflow-service logs
- Verify RabbitMQ queues are bound correctly
- Check processed_events table for duplicates
- Increase wait timeout in Step 3

## Conclusion

This E2E test package provides comprehensive validation of CivicLink's distributed architecture, demonstrating:

- **End-to-end user journeys** through the complete system
- **Asynchronous event processing** with eventual consistency
- **Service resilience** and recovery from failures
- **Email delivery** via Mailpit
- **File uploads** with multipart form data
- **Role-based access control** across services
- **Analytics read model** consistency
- **Export functionality** with file format validation

All tests pass against a fresh `docker compose up --build`, validating that the system meets its acceptance criteria.
