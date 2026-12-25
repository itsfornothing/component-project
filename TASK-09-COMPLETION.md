# Task 09 Completion Summary

## Task: `issue-service` — endpoints and consumers

### Implementation Status: ✅ COMPLETE

## Implemented Scope

- `POST /reports` — citizen-only multipart submission with zod field coercion/validation, `POST /geo/validate` and `GET /geo/reverse` calls using a 2 s timeout, pre-generated report ID, photo storage, single-transaction report insert + `report.submitted` outbox enqueue, and photo cleanup on transaction failure.
- `GET /reports` — role-scoped listing (citizen own, officer department, admin all) with `status`, `category`, `from`, `to`, `page` (default 1), and `limit` (default 20, max 100).
- `GET /reports/:id` — returns `404` for reports the caller may not see; `GET /reports/:id/photo` enforces ownership/role and supports `?size=thumb`; `GET /categories` is public.
- Consumers via `processOnce`: `report.status_changed` and `report.assigned` with stale-event timestamp guards and idempotent redelivery handling.
- `server.js` — `connectWithBackoff`, `runMigrations`, relay startup, both consumers, OpenAPI docs at `/docs`, and health endpoint.
- Integration fix: `fetchAddressText` now parses the geo-service `GET /geo/reverse` contract `{ address }` (while retaining plain-string and `{ addressText }` compatibility); returns `null` on any failure.

## Acceptance Verification

| Criterion | Evidence |
| --- | --- |
| Supertest 201/400/401/403/404/422/503 incl. geo timeout | `services/issue-service/__tests__/reports.test.js` — passes |
| fast-check Property 5 (422 iff geo invalid) | Exact `Feature: civic-link, Property 5: ...` tag, `numRuns: 100` — passes |
| fast-check Property 6 (role-scoped list never leaks) | Exact `Feature: civic-link, Property 6: ...` tag, `numRuns: 100` — passes |
| fast-check Property 12 (department sync) | Exact `Feature: civic-link, Property 12: ...` tag, `numRuns: 100` — passes |
| Stale-event guard and idempotency | Consumer handler tests pass |
| `jest-openapi` contract tests | Included across API suites — pass |
| Regression: real geo `{ address }` response shape | `201 — accepts plain-string and addressText reverse-geocode responses` plus default fake geo response updated to `{ address }` — passes |

## Test Results

- `npm test -w @civic-link/issue-service`: **3 suites, 124 tests passed**
- Coverage: **96.89% statements / 88.79% branches / 91.66% functions / 97.46% lines**
- Root `npm test`: **exit 0**, lint + all workspaces pass
- `npm run test:integration`: **4 tests passed**
- E2E (`tests/e2e`): **3 suites, 20 tests passed**

## Live Stack Verification

- Rebuilt `component-proj-issue-service` image and recreated the container; all 11 Compose services healthy.
- Created a report through the gateway with real auth and real geo-service: `201`, `address_text` exactly matched `GET /geo/reverse` response.
- Verified `GET /api/reports`, `GET /api/reports/:id`, photo (`200`, 286-byte JPEG) and thumbnail (`200`, 200x200 JPEG).
- Verified invalid coordinates return `422 INVALID_COORDINATES` and admin submission returns `403 FORBIDDEN`.
- Verified outbox row `routing_key = report.submitted` with matching `addressText` was relayed (`sent_at` set), and geo-service `report_locations` synced the submitted geometry/category/status/address.

## Notes

- All changes remain uncommitted; no commits were created.
- Related working-tree change: `services/issue-service/src/services/reports.service.js` and `services/issue-service/__tests__/reports.test.js`.
