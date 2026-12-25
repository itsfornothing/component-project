# E2E Tests for CivicLink

End-to-end tests that validate the complete system behavior against a running Docker Compose stack.

## Prerequisites

- Docker and Docker Compose installed
- CivicLink services running: `docker compose up --build` (from project root)
- All services must be healthy before running tests

## Running the Tests

From the project root:

```bash
# Run all e2e tests
npm run test:e2e

# Or run from this directory
cd tests/e2e
npm test

# Run specific test suites
npm run test:primary      # Primary scenario (11 steps)
npm run test:resilience   # Resilience test
```

## Test Suites

### Primary Scenario (`primary-scenario.test.js`)

Validates Requirements 27.5 through an 11-step user journey:

1. **Admin login** - Admin logs in with seeded credentials from .env.example
2. **Read departments** - Admin reads departments and picks Roads
3. **Create officer** - Admin creates an officer in Roads; waits up to 15s for the officer to appear in workflow's officers table
4. **Citizen registration** - Citizen registers; Mailpit shows the welcome email
5. **Report submission** - Citizen submits a report with a small PNG photo and coordinates; status is `Submitted`; Mailpit shows confirmation email
6. **Report assignment** - Admin assigns the report to Roads and the officer (retry up to 15s if 422); officer and citizen notifications appear
7. **Status transitions** - Officer transitions to `InProgress`, then `Resolved` with a note; citizen has a Resolved notification; GET shows `Resolved`
8. **Authorization check** - Citizen calling POST /api/workflow/reports/:id/status returns 403
9. **Analytics summary** - Admin GET /api/analytics/summary counts ≥1 resolved report
10. **PDF export** - Admin GET /api/analytics/export?format=pdf returns a valid PDF (starts with `%PDF`)
11. **Excel export** - Admin GET /api/analytics/export?format=xlsx returns a valid Excel file (starts with `PK` magic bytes)

### Resilience Test (`resilience.test.js`)

Validates Requirements 27.6 - eventual consistency after service failure:

1. Citizen exists and is logged in
2. `docker compose stop notification-service`
3. Citizen submits a report → 201
4. `docker compose start notification-service`
5. Citizen's submission notification appears within 60s via `waitFor`

## Helpers

### `waitFor(fn, options)`

Polls a function until it returns a truthy value or times out.

```javascript
const result = await waitFor(
  async () => {
    const response = await axios.get('/api/something');
    return response.data.ready ? response.data : false;
  },
  { timeout: 15000, interval: 1000 }
);
```

### `MailpitClient`

Client for interacting with the Mailpit API (http://localhost:8025/api/v1).

```javascript
const mailpit = new MailpitClient();

// Get all messages
const messages = await mailpit.getMessages();

// Search by recipient
const userMessages = await mailpit.getMessagesByRecipient('user@example.com');

// Wait for a specific message
const welcomeEmail = await mailpit.waitForMessage((msg) => msg.Subject?.includes('Welcome'), 15000);

// Clear all messages
await mailpit.deleteAllMessages();
```

### `generateSmallPNG()`

Generates a small valid 10×10 PNG image in-memory (no file I/O).

```javascript
const pngBuffer = generateSmallPNG();
form.append('photo', pngBuffer, {
  filename: 'test.png',
  contentType: 'image/png',
});
```

## Configuration

Tests target:

- Gateway: `http://localhost:8080`
- Mailpit API: `http://localhost:8025/api/v1`
- Admin credentials: `admin@civiclink.local` / `Admin1234!` (from .env.example)

## Timeouts

- Jest test timeout: 120 seconds
- `waitFor` default timeout: 15 seconds (configurable)
- Mailpit `waitForMessage` default timeout: 15 seconds

## Notes

- Tests run sequentially (`--runInBand`) to avoid race conditions
- The resilience test stops and starts Docker Compose services
- Tests create unique email addresses using timestamps to avoid conflicts
- All tests use the gateway URL (`http://localhost:8080`) as the single entry point
