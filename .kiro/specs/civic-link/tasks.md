# Implementation Plan

## Conventions

- Work in order. A task is complete only when its acceptance checks pass and `npm test` (available from task 0 onward) still passes.
- Each task ends with a *Requirements* reference. Numbers refer to `requirements.md`.
- **Build context is always the repo root** for every backend image so `libs/` is visible: `build: { context: ., dockerfile: services/<name>/Dockerfile }`. Each service task adds its own Compose block; task 24 only completes and cross-checks the whole file.
- **Testability pattern.** Every service exports `createApp(deps)` from `src/app.js` (deps: `pool`, `auth`, HTTP clients, config) and starts the server in `src/server.js`. Event handlers are plain async functions `handleX({ pool, envelope, deps })`. API and consumer tests use a real Postgres via `startPostgres` from `libs/service-kit` (PostGIS image for geo-service). RabbitMQ is used only in integration and E2E tests; API tests assert outbox rows instead. Docker must be available to run `npm test`.
- **Auth in tests:** `createAuth({ getKey })` with keys from `makeTestKeys()` (task 3). No live JWKS calls in unit or API tests.
- Migrations are plain `.sql` files in `src/migrations/`, applied at startup by `runMigrations` from `libs/service-kit`.
- Record every non-obvious choice in `docs/DECISIONS.md` as you go.

## Property-to-task map

Every property test is tagged `Feature: civic-link, Property N: <text>` and runs ≥100 iterations with `fast-check`.

| Property | Task | Property | Task |
|---|---|---|---|
| 1 — Transition validity | 13 | 7 — Notification per event | 15 |
| 2 — History completeness | 13 | 8 — Analytics from events | 16 |
| 3 — Coordinate validation | 10 | 9 — Geocode cache | 11 |
| 4 — Event idempotency | 2, 15 | 10 — Marker currency | 11 |
| 5 — Valid coordinates required | 9 | 11 — Contact currency | 14 |
| 6 — Role-scoped visibility | 9 | 12 — Department sync | 9 |

---

- [x] 0. Repository scaffold
  - Create the directory tree: `libs/`, `services/`, `gateway/`, `web-frontend/`, `docs/diagrams/`, `tests/integration/`, `tests/e2e/`, `db-init/`, `rabbitmq/`, `scripts/`.
  - Root `package.json`: `"workspaces": ["libs/*", "services/*", "web-frontend"]`; scripts: `lint` = `eslint . && prettier --check .`; `test` = `npm run lint && npm test --workspaces --if-present`; `test:integration` and `test:e2e` = install then run the standalone packages under `tests/`; `seed:load` and `load:check` = `docker compose --profile tools run --rm load-tools node scripts/<file>`.
  - `.eslintrc.js`: `eslint:recommended` and `plugin:n/recommended` (`eslint-plugin-n`), with overrides for `web-frontend` (ES modules, React, browser env) and test files (Jest/Vitest env). `.prettierrc`, `.prettierignore`, `.gitignore` (`node_modules`, `dist`, `.env`, `*.pem`, `coverage`), `.dockerignore` (`node_modules`, `.git`, `coverage`, `docs`, `tests`).
  - `.env.example`: per-service DB passwords and URLs (`AUTH_DATABASE_URL` etc.), per-service ports (`AUTH_PORT=3001`…), per-service DB passwords for init script (`AUTH_DB_PASSWORD` etc.), `RABBITMQ_URL`, `AUTH_JWKS_URL`, JWT key paths, admin credentials, `GEO_SERVICE_URL`, `ISSUE_SERVICE_URL`, SMTP settings, `SERVICE_AREA_BBOX`, Nominatim settings, `VITE_API_BASE_URL` (build arg note).
  - Root `README.md`: overview, prerequisites (Docker, Node 20), setup (`cp .env.example .env && docker compose up --build`), test commands (`npm test`, `npm run test:integration`, `npm run test:e2e`, `npm run load:check`), demo credentials (`admin@civiclink.local` / `Admin1234!`), env reference, Swagger UI URLs (`/docs/<service>/`).
  - *Acceptance:* `npm install` links all workspaces without errors; `npm run lint` passes on the empty scaffold; directory tree matches the design.
  - *Requirements: 29.6, 30.8*

- [x] 1. `libs/service-kit`
  - Package `@civic-link/service-kit`; deps: `pino`, `uuid`, `axios`, `pg`; dev dep: `testcontainers`.
  - `logger(serviceName)`: returns a `pino` logger emitting JSON lines with `service` and `correlationId` fields.
  - `correlationId()` middleware: reads `X-Correlation-ID` from the request or generates a UUID v4; sets it on `res` and `req.log`.
  - `HttpError(status, code, message)` and `errorHandler()`: zod `ZodError` → 422 `VALIDATION_ERROR`; JSON parse errors and wrong Content-Type → 400 `MALFORMED_REQUEST`; everything else logged and returned as 500 `INTERNAL_ERROR`. Response body: `{ error: { code, message } }`.
  - `notFound()` middleware returning 404 `NOT_FOUND`.
  - `healthRouter()`: `GET /health` → `{ status: 'ok' }`.
  - `httpClient({ baseURL, timeoutMs })`: Axios instance that forwards `X-Correlation-ID` from `AsyncLocalStorage` and an optional `Authorization` header.
  - `runMigrations(pool, dir)`: reads `*.sql` files from `dir` in lexicographic order; records applied files in `schema_migrations`; guards with `pg_advisory_xact_lock` so concurrent startups are safe; idempotent.
  - `connectWithBackoff(fn)`: calls `fn()` retrying at 1 s, 2 s, 4 s, 8 s, 16 s, then 30 s cap.
  - `test-utils/startPostgres({ postgis = false })`: starts a Testcontainers Postgres (or PostGIS) container and returns `{ pool, url, stop }`.
  - *Acceptance:* unit tests for error-code mapping (400, 422, 500), correlation-ID header generated and echoed, backoff sequence (mock `fn` failing N times then succeeding), and migration-runner idempotency (applying the same SQL twice leaves one row in `schema_migrations`).
  - *Requirements: 30.6, 30.4, 1.7*

- [x] 2. `libs/event-contracts`
  - Package `@civic-link/event-contracts`; deps: `amqplib`, `ajv`, `ajv-formats`, `uuid`.
  - JSON Schemas:
    - `envelope.v1.json`: required `eventId` (string, uuid), `eventType` (string), `version` (integer), `occurredAt` (string, date-time), `producer` (string), `data` (object).
    - `user.registered.v1.json`, `user.updated.v1.json` per design payloads.
    - `report.submitted.v1.json`: includes optional nullable `addressText`.
    - `report.assigned.v1.json` per design.
    - `report.status_changed.v1.json`: includes required boolean `viaAssignment`.
  - `validate(eventType, data)`: AJV with `ajv-formats`; compiled and cached per type; throws `ValidationError` listing all failures; unknown `eventType` throws.
  - `OUTBOX_DDL`: exported SQL string — `CREATE TABLE IF NOT EXISTS outbox (id BIGSERIAL PRIMARY KEY, routing_key TEXT NOT NULL, payload JSONB NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), sent_at TIMESTAMPTZ)`.
  - `enqueue(client, routingKey, data)`: validates `data` via the schema for `routingKey`, builds envelope with fresh `eventId` (never regenerated on retry), inserts outbox row using the caller's pg transaction client.
  - `startRelay({ pool, connection, serviceName })`: every second, `SELECT … WHERE sent_at IS NULL ORDER BY id LIMIT 50 FOR UPDATE SKIP LOCKED`; publish each row to exchange `civiclink.events` (topic, durable, persistent) with publisher confirms; set `sent_at = NOW()` on confirm; leave unsent on failure.
  - `TOPOLOGY`: object listing all 15 consumer queues (`<service>.<routingKey>`) and 5 DLQs with their exchange bindings. Used to generate `rabbitmq/definitions.json` and re-asserted idempotently on `consume()`.
  - `consume({ connection, service, routingKey, handler })`: asserts `civiclink.events` (topic) and `civiclink.dlx` (direct) exchanges; asserts the durable queue `<service>.<routingKey>` with `x-dead-letter-exchange: civiclink.dlx` and `x-dead-letter-routing-key: <service>.dlq`; parses envelope; schema-invalid → ack + route to `<service>.dlq`; handler success → ack; handler failure → republish with `x-retry + 1` after 1 s / 2 s / 4 s, acking the original; after 3rd retry → ack + route to DLQ.
  - `processOnce(pool, envelope, fn)`: one transaction; `INSERT INTO processed_events (event_id, processed_at) VALUES ($1, NOW()) ON CONFLICT DO NOTHING RETURNING event_id`; calls `fn(client)` only when a row was inserted; commits; returns `'processed'` or `'duplicate'`.
  - *Acceptance:* unit tests: valid envelope passes; missing `eventId` throws; unknown `eventType` throws; `enqueue` row contains correct `routing_key` and envelope JSON; relay leaves the row unsent when publish channel rejects (mock); `consume` routes schema-invalid envelopes to DLQ without calling handler; `consume` routes to DLQ after 3 handler failures; fast-check property: `processOnce` run N times for one `eventId` calls `fn` exactly once (Property 4, library level).
  - *Requirements: 25.1–25.7, 4.3*

- [x] 3. `libs/auth-middleware`
  - Package `@civic-link/auth-middleware`; deps: `jwks-rsa`, `jsonwebtoken`.
  - `createAuth({ jwksUri = process.env.AUTH_JWKS_URL, getKey })` returns `{ requireAuth(roles = []) }`. Without `getKey` it uses `jwks-rsa` with a 10-minute cache. Verification pins `algorithms: ['RS256']`.
  - Missing, malformed, expired, or invalid token → 401. Role not in `roles` → 403. Success sets `req.user = { sub, role, departmentId }`.
  - `test-utils/makeTestKeys()`: generates an RSA key pair; returns `{ signToken(claims, opts), getKey }` for use in tests without any network calls.
  - *Acceptance:* tests: valid token + matching role passes; expired token → 401; wrong role → 403; missing header → 401; HS256 token rejected; `alg: none` rejected.
  - *Requirements: 30.3, 2.1, 2.2*

- [x] 4. Postgres, RabbitMQ, and skeleton Compose
  - `db-init/init.sh` (executable shell script, `psql -v ON_ERROR_STOP=1`): creates per-service `LOGIN` roles with passwords read from env vars (`AUTH_DB_PASSWORD`, `ISSUE_DB_PASSWORD`, `GEO_DB_PASSWORD`, `WORKFLOW_DB_PASSWORD`, `NOTIF_DB_PASSWORD`, `ANALYTICS_DB_PASSWORD`); creates each database with `CREATE DATABASE <db> OWNER <role>`; runs `REVOKE CONNECT ON DATABASE <db> FROM PUBLIC` for each; connects to `geo_db` as superuser and runs `CREATE EXTENSION IF NOT EXISTS postgis`.
  - Run `node libs/event-contracts/src/topology.js > rabbitmq/definitions.json` to generate the RabbitMQ definitions file from `TOPOLOGY`. The script outputs the JSON structure RabbitMQ's management plugin expects (exchanges, queues, bindings). Check this file into the repo.
  - `rabbitmq/rabbitmq.conf`: `load_definitions = /etc/rabbitmq/definitions.json`.
  - Skeleton `docker-compose.yml` with three services:
    - `postgres`: `postgis/postgis:16-3.4-alpine`; env `POSTGRES_USER`, `POSTGRES_PASSWORD`; init script `./db-init/init.sh` mounted at `/docker-entrypoint-initdb.d/`; volume `pgdata`; healthcheck `pg_isready -U $POSTGRES_USER`.
    - `rabbitmq`: `rabbitmq:3-management-alpine`; mounts `rabbitmq/rabbitmq.conf` and `rabbitmq/definitions.json`; healthcheck `rabbitmq-diagnostics ping`.
    - `mailpit`: `axllent/mailpit`; no healthcheck required.
  - *Acceptance:* `docker compose up -d postgres rabbitmq mailpit` reaches healthy; `psql -U civiclink -c '\l'` lists six databases; `psql -U geo_svc -d geo_db -c 'SELECT postgis_version()'` succeeds; `psql -U auth_svc -d issue_db` is refused (access denied); RabbitMQ management API at `http://localhost:15672/api/queues` lists 15 consumer queues and 5 DLQs.
  - *Requirements: 28.4, 30.2, 25.1*

- [x] 5. `auth-service` — data layer, keys, image
  - Scaffold `services/auth-service/` with the standard layout (routes, controllers, services, repositories, events/publishers, config, app.js, server.js, `src/migrations/`).
  - `package.json` deps: `express`, `pg`, `bcryptjs`, `jsonwebtoken`, `zod`, `swagger-ui-express`, `yaml`, `@civic-link/auth-middleware`, `@civic-link/event-contracts`, `@civic-link/service-kit`; dev deps: `jest`, `supertest`.
  - `config/index.js`: reads `AUTH_DATABASE_URL`, `AUTH_PORT`, `RABBITMQ_URL`, `JWT_PRIVATE_KEY_PATH`, `JWT_PUBLIC_KEY_PATH`, `AUTH_JWKS_URL`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`; throws on missing values.
  - `src/migrations/001_init.sql`: `users` table (per design) and `outbox` table (`OUTBOX_DDL` from event-contracts).
  - Key management in `services/auth.service.js`: on startup check if the private-key file exists; if not, `crypto.generateKeyPairSync('rsa', { modulusLength: 2048 })`, write PEMs; derive `kid` from the SHA-256 thumbprint of the public key DER. The `/app/keys` directory is created and owned by `node` in the Dockerfile.
  - Seed admin: after key management, query `users` for any admin; if none, insert with `bcryptjs` hash and `ADMIN_EMAIL`/`ADMIN_PASSWORD`.
  - `Dockerfile` (shared pattern for all backend services): stage 1 `node:20-alpine` — copy root `package.json` + lockfile + `libs/` + service's `package.json`, `npm ci -w services/auth-service`; copy service `src/`; stage 2 `node:20-alpine` — copy node_modules + src, `USER node`, `HEALTHCHECK CMD wget -qO- http://localhost:3001/health || exit 1`.
  - Add auth-service Compose block: `build: { context: ., dockerfile: services/auth-service/Dockerfile }`; `environment:` block with only its own variables; `depends_on` healthy postgres and rabbitmq; `volumes: [jwt-keys:/app/keys]`.
  - *Acceptance:* image builds from repo root; key generation and admin seed are idempotent (unit tests); `docker compose up auth-service` reaches healthy.
  - *Requirements: 3.5, 28.1, 28.2, 30.2*

- [x] 6. `auth-service` — register, login, JWKS, me
  - `POST /auth/register`: zod validates (`fullName`, `email`, `password` 8–72 chars); ignore any `role` field (force `citizen`); hash with `bcryptjs` cost ≥10; insert user and `enqueue('user.registered')` in one transaction; return 201 without `password_hash`; duplicate email → 409 `EMAIL_CONFLICT`; malformed JSON → 400; validation failure → 422.
  - `POST /auth/login`: look up by email; compare against a constant-time dummy hash for unknown emails so timing is uniform; wrong password or unknown email → 401 (identical message); inactive user → 403; sign RS256 JWT with `kid`, claims `{ sub, role, departmentId }`, 1 h expiry; return `{ token, user }`.
  - `GET /auth/me` (any authenticated role): return current user profile (no `password_hash`).
  - `GET /.well-known/jwks.json` (no auth): read public PEM; return `{ keys: [{ kid, kty, use, alg, n, e }] }`.
  - `GET /health` via `healthRouter()`.
  - `server.js` starts `connectWithBackoff` for Postgres and RabbitMQ, then `startRelay`.
  - *Acceptance:* Supertest covers 201, 400, 401, 403, 409, 422; `POST /auth/register` with `role: 'admin'` in body yields a citizen; a 73-char password → 422; a token from login verifies against the served JWKS; an outbox row exists after registration.
  - *Requirements: 1.1–1.10, 2.1, 2.2, 4.1, 4.3*

- [x] 7. `auth-service` — admin user management and OpenAPI
  - `GET /users` (admin): `role` and `departmentId` query filters; `page`/`limit` pagination; return user list (no `password_hash`).
  - `POST /users` (admin): validate role in `['officer','admin']`; optional `departmentId`; `enqueue('user.registered')` in same transaction; return 201.
  - `PATCH /users/:id` (admin): accept `role`, `departmentId`, `isActive`; apply changes; `enqueue('user.updated')` in the same transaction only when at least one of those fields changed; return 200.
  - `openapi.yaml` covering every endpoint with request/response schemas. Swagger UI at `GET /docs` via `swagger-ui-express`.
  - *Acceptance:* Supertest covers success paths, 403 for non-admins, 404 for unknown IDs; `jest-openapi` contract test for each endpoint; `user.updated` outbox row only on relevant changes; non-admin `GET /users` → 403.
  - *Requirements: 3.1–3.7, 4.2, 26.1–26.3*

- [x] 8. `issue-service` — data layer and photo pipeline
  - Scaffold `services/issue-service/` with standard layout.
  - `package.json` deps: `express`, `pg`, `multer`, `sharp`, `uuid`, `zod`, `swagger-ui-express`, `yaml`, workspace libs; dev deps: `jest`, `supertest`.
  - `src/migrations/`: `001_categories.sql` (create + seed idempotently: Road Damage, Water Interruption, Waste Collection, Streetlight, Drainage, Other); `002_reports.sql` (`reports` table per design including `status_event_at` and `assignment_event_at`, plus indexes on `(citizen_id, created_at DESC)`, `status`, `department_id`, `created_at`); `003_processed_events.sql`; `004_outbox.sql` (`OUTBOX_DDL`).
  - Photo pipeline: `multer.memoryStorage()` with `limits: { fileSize: 5 * 1024 * 1024 }`; multer's `LIMIT_FILE_SIZE` error maps to 422 before controller logic runs; magic-byte check on the buffer (`FF D8 FF` for JPEG, `89 50 4E 47 0D 0A 1A 0A` for PNG) — anything else → 422; `sharp(buf).rotate().jpeg()` pipeline (`.rotate()` strips EXIF including GPS; never call `.withMetadata()`); write `original.jpg` and a 200×200 `thumb.jpg` to `/app/uploads/<reportId>/`.
  - `Dockerfile` following the shared pattern; `HEALTHCHECK CMD wget -qO- http://localhost:3002/health || exit 1`; `issue-photos` volume at `/app/uploads`.
  - Add Compose block.
  - *Acceptance:* unit tests: JPEG and PNG pass magic-byte check; GIF and PDF rejected; a buffer 1 byte over 5 MB → 422; a JPEG with embedded GPS EXIF has no EXIF metadata after the sharp pipeline.
  - *Requirements: 5.2, 5.3, 6.5, 30.3*

- [x] 9. `issue-service` — endpoints and consumers
  - `POST /reports` (citizen only; officer/admin → 403): zod-validate multipart fields (coerce lat/lng to numbers); call `httpClient.post('/geo/validate', …)` with 2 s timeout — `valid: false` → 422; unreachable/timeout → 503; call `httpClient.get('/geo/reverse', …)` with 2 s timeout for `addressText` (null on any failure); pre-generate `reportId`; write photo files; in one transaction insert report and `enqueue('report.submitted', { …, addressText })`; delete photo files if transaction throws; return 201.
  - `GET /reports`: citizen sees own; officer sees `department_id` matching JWT `departmentId` (read-only scoping per Req 15.4); admin sees all; filters `status`, `category`, `from`, `to`; `page` (default 1) / `limit` (default 20, max 100). `GET /reports/:id` returns 404 for anything the caller may not see (including non-owner citizen, Req 17.4). `GET /reports/:id/photo` checks ownership/role; serves file; `?size=thumb` returns thumbnail. `GET /categories` — no auth.
  - Consumers via `processOnce`: `report.status_changed` → `UPDATE reports SET status=$1, status_event_at=$2 WHERE report_id=$3 AND (status_event_at IS NULL OR status_event_at < $2)`; `report.assigned` → same guard pattern for `department_id`, `officer_id`, `assignment_event_at`.
  - `server.js`: `connectWithBackoff`, `runMigrations`, start relay and both consumers. `openapi.yaml` and `/docs`.
  - *Acceptance:* Supertest for 201, 400, 401, 403, 404, 422, 503 (stub geo, including timeout path); fast-check Property 5 (422 iff geo returns invalid); Property 6 (role-scoped list never leaks); Property 12 (department sync); stale-event test (older `occurredAt` does not overwrite a newer stored value); idempotency test (same event twice leaves one update); `jest-openapi` contract tests.
  - *Requirements: 5.1–5.8, 6.1–6.6, 7.1, 7.2, 25.2*

- [x] 10. `geo-service` — data layer and coordinate validation
  - Scaffold `services/geo-service/` with standard layout.
  - `package.json` deps: `express`, `pg`, `bottleneck`, `zod`, `swagger-ui-express`, `yaml`, workspace libs (use Node 20 built-in `fetch`; do not add `node-fetch`).
  - Migrations: `001_report_locations.sql` (nullable `geom GEOGRAPHY(Point,4326)`, nullable `category`, `status DEFAULT 'Submitted'`, `status_event_at`, GIST index on `geom`); `002_geocode_cache.sql`; `003_processed_events.sql`. PostGIS extension already exists (task 4).
  - Parse `SERVICE_AREA_BBOX` (`minLng,minLat,maxLng,maxLat`, default whole world) at startup; throw on malformed value.
  - `POST /geo/validate` (no auth): latitude outside [-90,90] or longitude outside [-180,180] → `{ valid: false, reason: "coordinate out of range" }`; outside bbox → `{ valid: false, reason: "outside service area" }`; otherwise → `{ valid: true }`.
  - `Dockerfile` with PostGIS Testcontainers image; `HEALTHCHECK CMD wget -qO- http://localhost:3003/health || exit 1`. Add Compose block.
  - *Acceptance:* fast-check Property 3 (valid iff lat ∈ [-90,90] and lng ∈ [-180,180] and inside bbox); boundary values (-90, 90, -180, 180) explicitly asserted; Compose service reaches healthy.
  - *Requirements: 8.1–8.3*

- [x] 11. `geo-service` — spatial queries, reverse geocoding, and consumers
  - `GET /geo/nearby` (any authenticated role): `lat`, `lng`, `radius` (metres, max 50 000); `ST_DWithin` on `geom` geography column; `limit` default 100.
  - `GET /geo/reverse` (public, no auth): cache key `lat,lng` rounded to 5 decimals; check `geocode_cache`; on miss call Nominatim through Bottleneck (1 req/s, 2 s timeout) with `NOMINATIM_USER_AGENT`; store result in cache; on any failure return string `"${lat}, ${lng}"` without caching.
  - `GET /geo/markers` (public): `SELECT report_id, ST_Y(geom::geometry) AS latitude, ST_X(geom::geometry) AS longitude, status FROM report_locations WHERE geom IS NOT NULL AND status <> 'Rejected'`; optional `bbox` filter via `ST_MakeEnvelope`; optional `category` filter; `limit` default and max 500; no PII returned. (Note: `ST_Y` = latitude, `ST_X` = longitude.)
  - Consumers via `processOnce`:
    - `report.submitted` → `INSERT (report_id, geom, address_text, category, status) VALUES (…, 'Submitted') ON CONFLICT (report_id) DO UPDATE SET geom = EXCLUDED.geom, address_text = EXCLUDED.address_text, category = EXCLUDED.category` (status is left untouched on conflict; already-set status from an earlier `status_changed` is preserved).
    - `report.status_changed` → `INSERT (report_id, status, status_event_at) … ON CONFLICT (report_id) DO UPDATE SET status = EXCLUDED.status, status_event_at = EXCLUDED.status_event_at WHERE report_locations.status_event_at IS NULL OR report_locations.status_event_at < EXCLUDED.status_event_at`.
  - `openapi.yaml` and `/docs`. No relay needed (geo publishes nothing).
  - *Acceptance:* Supertest for all endpoints including Nominatim failure fallback (stub HTTP server returning 503); fast-check Property 9 (a cached coordinate returns the same string and the stub is not called again); Property 10 (marker status equals the latest event status for any event-arrival order); test that `status_changed` before `submitted` creates a row that is correctly filled in by the later `submitted` and never reset to `Submitted`; markers omit Rejected and null-geom rows.
  - *Requirements: 9.1–9.5, 10.1–10.4, 25.2*

- [x] 12. `workflow-service` — data layer, departments, officer cache
  - Scaffold `services/workflow-service/` with standard layout.
  - `package.json` deps: `express`, `pg`, `zod`, `swagger-ui-express`, `yaml`, workspace libs.
  - Migrations: `001_departments.sql` (seed Roads, Water, Sanitation, Electricity, Drainage idempotently); `002_assignments.sql` (`is_current BOOLEAN DEFAULT TRUE`, index on `(report_id, is_current)`); `003_status_history.sql`; `004_report_cache.sql`; `005_officers.sql` (`user_id`, `department_id`, `is_active`, `event_at`, `updated_at`); `006_processed_events.sql`; `007_outbox.sql`.
  - `GET /departments` (any authenticated role); `POST /departments` (admin); `PATCH /departments/:id` (admin); `DELETE /departments/:id` (admin — 409 when a current assignment or active officer references the department).
  - `user.registered` consumer (via `processOnce`): if `role = 'officer'`, upsert `officers(user_id, department_id, is_active = true, event_at = occurredAt)`.
  - `user.updated` consumer (via `processOnce`): upsert `officers` only when `occurredAt > event_at` (or `event_at IS NULL`); set `is_active = false` when the new `role` is not `officer`.
  - `Dockerfile` following shared pattern; `HEALTHCHECK CMD wget -qO- http://localhost:3004/health || exit 1`. Add Compose block.
  - *Acceptance:* Supertest for department CRUD (201, 200, 409, 403); consumer tests for insert, update, stale-event ignore (older `occurredAt` does not overwrite), and idempotency.
  - *Requirements: 11.1–11.6, 15.1, 15.2, 25.2*

- [x] 13. `workflow-service` — assignment, status machine, history, and queue
  - Pure `TRANSITIONS` map (no `Assigned` in `Assigned`'s targets; `InProgress→Assigned` present — this is the officer-initiated reassign via the status endpoint, not a new assignment record):
    ```js
    const TRANSITIONS = {
      Submitted:  ['Assigned', 'Rejected'],
      Assigned:   ['InProgress', 'Rejected'],
      InProgress: ['Resolved', 'Assigned'],
    };
    ```
  - `POST /workflow/reports/:id/assign` (admin): validate body; call `GET ${ISSUE_SERVICE_URL}/reports/:id` forwarding caller JWT (404 → 404; 503/timeout → 503); `INSERT INTO report_cache … ON CONFLICT DO NOTHING` from the response; then one transaction: `SELECT … FOR UPDATE` on `report_cache`; `Resolved`/`Rejected` → 409; if `officerId` given verify it in `officers` (active, matching department) → 422 otherwise; set `is_current = FALSE` on existing assignments; insert new assignment; update `report_cache.department_id`; `enqueue('report.assigned')`; if status is `Submitted` or `InProgress`, transition to `Assigned`, write `status_history`, `enqueue('report.status_changed', { …, viaAssignment: true })`; if status is already `Assigned`, publish only `report.assigned`.
  - `POST /workflow/reports/:id/status` (officer or admin): `SELECT … FOR UPDATE` on `report_cache`; validate via TRANSITIONS (409); officer must own the current assignment or belong to the same department in the local `officers` table (403); admin bypasses; `Resolved`/`Rejected` require non-empty note (422); write `status_history`, update cache, `enqueue('report.status_changed', { …, viaAssignment: false })`; all in one transaction.
  - `GET /workflow/reports/:id/history` (owner via `report_cache.citizen_id`, officer, admin): ordered by `changed_at`.
  - `GET /workflow/queue` (officer): join `assignments` (`is_current = true`) with `report_cache`; filter by `officer_id = req.user.sub OR (officer_id IS NULL AND department_id = officer's department from officers table)`; paginated.
  - `report.submitted` consumer (via `processOnce`): `INSERT INTO report_cache … ON CONFLICT DO NOTHING`.
  - `server.js`: `connectWithBackoff`, `runMigrations`, relay, all three consumers. `openapi.yaml` and `/docs`.
  - *Acceptance:* fast-check Property 1 (a transition accepted iff in TRANSITIONS map, 100 iterations); Property 2 (N valid transitions → exactly N `status_history` rows, no duplicates); Supertest for assign/status/history/queue covering 200, 201, 403, 404, 409, 422, 503; concurrency test (two simultaneous status requests on one report — only one succeeds); `InProgress→Assigned` via status endpoint sets `viaAssignment: false`; reassign via assign endpoint on `InProgress` publishes both events with `viaAssignment: true`; duplicate `report.submitted` leaves one cache row.
  - *Requirements: 12.1–12.5, 13.1–13.7, 14.1, 15.3, 15.4, 27.1, 27.2*

- [x] 14. `notification-service` — data layer and user contacts
  - Scaffold `services/notification-service/` with standard layout plus `templates/` directory.
  - `package.json` deps: `express`, `pg`, `nodemailer`, `zod`, `swagger-ui-express`, `yaml`, workspace libs.
  - Migrations: `001_user_contacts.sql` (`user_id`, `email`, `full_name`, `role`, `department_id`, `is_active`, `event_at`); `002_notifications.sql` (per design plus `email_attempts INT NOT NULL DEFAULT 0`, `UNIQUE (event_id, recipient_user_id)` partial index `WHERE event_id IS NOT NULL`); `003_processed_events.sql`.
  - Plain-text templates with `{{variable}}` substitution: `report.submitted.txt`, `report.assigned.officer.txt`, `report.assigned.citizen.txt`, `report.status_changed.txt`, `user.registered.txt`. Renderer throws on a missing variable.
  - `user.registered` consumer (via `processOnce`): upsert `user_contacts`; insert welcome notification; attempt delivery.
  - `user.updated` consumer (via `processOnce`): upsert `user_contacts` with new email, role, `department_id`, `is_active`, only when `occurredAt > event_at`.
  - `nodemailer` transport → `mailpit:1025` (no auth, no TLS).
  - `Dockerfile` following shared pattern; `HEALTHCHECK CMD wget -qO- http://localhost:3005/health || exit 1`. Add Compose block.
  - *Acceptance:* fast-check Property 11 (after any ordering and duplication of `user.updated` events, the `user_contacts` row reflects the newest `occurredAt`, including `is_active`); template rendering test for all five templates; welcome email visible in Mailpit after `user.registered` consumed.
  - *Requirements: 16.5, 16.6, 16.8, 25.2*

- [x] 15. `notification-service` — event consumers, delivery, and API
  - `report.submitted` consumer (via `processOnce`): insert one notification for the citizen; attempt delivery.
  - `report.assigned` consumer (via `processOnce`): insert notification for the citizen; if `officerId` present insert for that officer; if no `officerId`, insert for every active officer in `user_contacts` matching `departmentId`; attempt delivery for each.
  - `report.status_changed` consumer (via `processOnce`): if `viaAssignment = true` → skip citizen notification entirely (S3, payload-based, not order-dependent); otherwise insert citizen notification and attempt delivery.
  - Delivery after `processOnce` commits: look up recipient's email in `user_contacts`; if absent, leave `email_status = 'pending'` and stop; otherwise attempt up to 3 sends (1 s / 2 s / 4 s backoff), incrementing `email_attempts`; on success set `email_status = 'sent'`; on 3rd failure set `email_status = 'failed'`. Message is always acked once rows are committed; delivery never blocks or nacks.
  - Retry job every 60 s: `SELECT … FROM notifications WHERE email_status IN ('pending','failed') AND email_attempts < 10 AND created_at < NOW() - INTERVAL '30 seconds' FOR UPDATE SKIP LOCKED LIMIT 10`; one attempt per row.
  - `GET /notifications` (own, newest first, paginated); `GET /notifications/unread-count` (`{ count }`); `PATCH /notifications/:id/read` (404 when not the caller's). `openapi.yaml` and `/docs`.
  - *Acceptance:* fast-check Property 7 (every consumed event of types `report.submitted`, `report.assigned`, `report.status_changed` with `viaAssignment=false`, `user.registered` creates ≥1 notification per intended recipient); Property 4 at service level (delivering any event N times → same rows as once); `viaAssignment=true` suppression test (zero citizen notifications, works in either delivery order relative to `report.assigned`); missing-contact test (row stays `pending`, then becomes `sent` after contact arrives and retry job runs); SMTP failure test (3 attempts → `failed`); Supertest for REST endpoints including 401, 404.
  - *Requirements: 16.1–16.4a, 16.7, 16.9, 17.1–17.4, 25.2*

- [x] 16. `analytics-service` — data layer and event consumers
  - Scaffold `services/analytics-service/` with standard layout.
  - `package.json` deps: `express`, `pg`, `pdfkit`, `exceljs`, `zod`, `swagger-ui-express`, `yaml`, workspace libs.
  - Migrations: `001_report_facts.sql` (nullable `category`, `created_at`, `latitude`, `longitude`; `status DEFAULT 'Submitted'`; `submitted_event_at`, `status_event_at`, `assignment_event_at`; indexes on `department_id`, `status`, `created_at`); `002_processed_events.sql`.
  - Consumers via `processOnce`, each an upsert guarded by its event timestamp:
    - `report.submitted`: `INSERT … ON CONFLICT (report_id) DO UPDATE SET category = EXCLUDED.category, created_at = EXCLUDED.created_at, latitude = EXCLUDED.latitude, longitude = EXCLUDED.longitude, submitted_event_at = EXCLUDED.submitted_event_at WHERE report_facts.submitted_event_at IS NULL OR report_facts.submitted_event_at < EXCLUDED.submitted_event_at`.
    - `report.assigned`: same pattern for `department_id`, `department_name`, `assigned_at`, `assignment_event_at`.
    - `report.status_changed`: same pattern for `status`, `resolved_at` (set to event time when `toStatus = 'Resolved'`, else left unchanged), `status_event_at`.
  - `Dockerfile` following shared pattern; `HEALTHCHECK CMD wget -qO- http://localhost:3006/health || exit 1`. Add Compose block.
  - *Acceptance:* fast-check Property 8 (for any permutation and duplication of one report's events with monotonically increasing `occurredAt`, the final `report_facts` row is identical to natural-order delivery); `status_changed` arriving first creates a valid row with null `category`; stale-event test (older `occurredAt` does not overwrite a more-recent field value).
  - *Requirements: 18.1, 18.2, 25.2*

- [x] 17. `analytics-service` — summary, list, and export
  - `GET /analytics/summary` (officer or admin): filters `from`, `to`, `category`, `departmentId`, `status` (apply to `created_at`); officer restricted to JWT `departmentId`; response has counts by status, by category, by department, and `avgResolutionHours`.
  - `GET /analytics/reports` (same filters and scoping; `page`/`limit`).
  - `GET /analytics/export?format=pdf|xlsx`: 401 unauthenticated; 403 citizen; 400 unknown format; same filters; cap at 10 000 rows; PDF via `pdfkit` (title, filters, table), `Content-Disposition: attachment; filename=export.pdf`; XLSX via `exceljs` (one worksheet), correct Content-Type and disposition.
  - `openapi.yaml` and `/docs`.
  - *Acceptance:* Supertest with seeded dataset (summary counts asserted exactly, officer scoping verified, 401, 403, 400 for bad format); PDF body starts with `%PDF`; XLSX re-opens with `exceljs` and contains expected rows; `jest-openapi` contract tests.
  - *Requirements: 18.3–18.7, 19.1–19.4, 26.1–26.3*

- [x] 18. API gateway (`gateway/nginx.conf`)
  - Full `nginx.conf` with `upstream` blocks for all six services using Docker Compose service names and ports.
  - `client_max_body_size 6m;` (covers 5 MB photo + form overhead).
  - `map $http_x_correlation_id $correlation_id { default $request_id; "~.+" $http_x_correlation_id; }` to pass or generate the ID.
  - API location blocks using regex so POST is never 301-redirected:
    - `location ~ ^/api/(auth|users)(/|$)` → auth-service; `rewrite ^/api/(.*)$ /$1 break;`
    - `location ~ ^/api/(reports|categories)(/|$)` → issue-service; same rewrite
    - `location ~ ^/api/geo(/|$)` → geo-service; same rewrite
    - `location ~ ^/api/(departments|workflow)(/|$)` → workflow-service; same rewrite
    - `location ~ ^/api/notifications(/|$)` → notification-service; same rewrite
    - `location ~ ^/api/analytics(/|$)` → analytics-service; same rewrite
  - `location /.well-known/` (prefix match, no rewrite) → auth-service.
  - Swagger: for each service an exact `location = /docs/<name>` returning 301 to `/docs/<name>/`, and `location ~ ^/docs/<name>/(.*)$` rewriting to `/docs/$1` on the upstream (so CSS/JS assets load).
  - `location = /healthz { return 200 'ok\n'; add_header Content-Type text/plain; }`.
  - CORS on every response with `always`: `Access-Control-Allow-Origin: http://localhost:3000`; methods `GET, POST, PATCH, DELETE, OPTIONS`; headers `Authorization, Content-Type, X-Correlation-ID`; `Access-Control-Expose-Headers: Content-Disposition`; `Access-Control-Max-Age: 86400`. `OPTIONS` returns 204 with same CORS headers.
  - Proxy headers: `Host`, `X-Real-IP`, `X-Forwarded-For`, `X-Correlation-ID: $correlation_id`.
  - Compose block: `nginx:alpine`; config mounted read-only; port `8080:80`; `depends_on` all six backend services at `service_healthy`; `healthcheck: test: ["CMD-SHELL", "wget -qO- http://localhost/healthz || exit 1"]`.
  - *Acceptance:* `curl localhost:8080/healthz` → 200; `curl localhost:8080/.well-known/jwks.json` → JWKS JSON; `curl -si -X POST localhost:8080/api/reports` → 401 (not 301 or 404); `curl localhost:8080/docs/auth/` → HTML containing `swagger`; `curl localhost:8080/docs/auth/swagger-ui.css` → 200; preflight `OPTIONS /api/reports` → 204 with `Access-Control-Allow-Origin`; a 5 MB multipart POST through the gateway is not rejected with 413.
  - *Requirements: 2.3, 24.1–24.4, 3.7*

- [x] 19. `web-frontend` — scaffold, API client, and auth context
  - `package.json` deps: `react`, `react-dom`, `react-router-dom`, `axios`, `react-leaflet`, `leaflet`, `recharts`; dev deps: `vite`, `@vitejs/plugin-react`, `vitest`, `jsdom`, `@testing-library/react`, `@testing-library/user-event`, `@testing-library/jest-dom`. `npm test` runs `vitest run`.
  - `Dockerfile`: stage 1 `node:20-alpine` — `ARG VITE_API_BASE_URL` declared before `RUN npm run build`; stage 2 `nginxinc/nginx-unprivileged:alpine` — serves `dist/` on port 8080 with `try_files $uri /index.html`; `HEALTHCHECK CMD wget -qO- http://localhost:8080/ || exit 1`. The `ARG` lives only in the Dockerfile, not in `vite.config.js`.
  - `src/services/api.js`: Axios instance with `baseURL = import.meta.env.VITE_API_BASE_URL`; request interceptor adds `Authorization: Bearer <token>` from `localStorage`; exports `setUnauthorizedHandler(fn)`; response interceptor — on 401 for any URL except `/auth/login`, clears token and calls the handler (not `navigate` directly, to avoid a React dependency in the API module).
  - `src/context/AuthContext.jsx`: `{ user, token, login(token), logout(), isAuthenticated }`; JWT payload decoded client-side for `sub`, `role`, `departmentId`; a provider rendered inside `<Router>` registers `setUnauthorizedHandler(() => { logout(); navigate('/login'); })`.
  - `src/leaflet-setup.js`: imports `leaflet/dist/leaflet.css` and fixes the default marker icon URLs for Vite's asset pipeline.
  - `src/hooks/useAuthedImage.js`: fetches a URL as a blob using the stored token; returns an object URL revoked on unmount (needed for `GET /reports/:id/photo` which requires auth).
  - `src/utils/statusLabel.js`: maps `InProgress` → `"In Progress"`, others passed through unchanged.
  - `ProtectedRoute`: redirects unauthenticated users to `/login`; renders a 403 page for disallowed roles.
  - Layout responsive from 360 px.
  - Compose block: `build: { context: ./web-frontend, args: { VITE_API_BASE_URL: http://localhost:8080 } }`; ports `3000:8080`.
  - *Acceptance:* `npm run build` completes; tests: Bearer header attached on requests; 401 response clears token and calls handler; 401 from `/auth/login` does not trigger logout; `ProtectedRoute` redirects and blocks wrong roles; image built with the build arg contains the gateway URL in the bundle.
  - *Requirements: 20.3, 20.4, 24.1, 30.9*

- [x] 20. `web-frontend` — login and registration pages
  - `LoginPage`: email + password form; `POST /api/auth/login`; on 200 call `login(token)` and redirect based on role (citizen → `/dashboard`, officer → `/queue`, admin → `/admin/users`); display 401 and 403 error messages.
  - `RegisterPage`: fullName, email, password; `POST /api/auth/register`; 201 → navigate to `/login` with a success message; show 409 (`EMAIL_CONFLICT`) and 422 errors.
  - `App.jsx` with all routes from the design route table, wrapped in `ProtectedRoute` with the correct role lists. `/reports/new` is citizen-only.
  - *Acceptance:* component tests: correct endpoint called on submit; error messages rendered for 401, 409, 422; successful login stores token and redirects to role-appropriate page; `role: 'admin'` in register body is not sent.
  - *Requirements: 20.1–20.3, 1.1, 1.4*

- [x] 21. `web-frontend` — citizen pages
  - `CitizenDashboard`: `GET /api/reports`; paginated list with status badges using `statusLabel`.
  - `NewReportPage`: title, description, category dropdown (`GET /api/categories`), optional photo file input; react-leaflet `MapContainer` where click sets a marker; `useMapEvents` drag handler debounced 500 ms calls `GET /api/geo/reverse` and displays the returned address (or raw coords on failure); on submit `POST /api/reports` as multipart; show 422 (invalid location) and 503 (try again later) messages.
  - `ReportDetailPage`: `GET /api/reports/:id`; photo via `useAuthedImage`; status timeline from `GET /api/workflow/reports/:id/history`; a 404 renders "Report not found or not accessible".
  - *Acceptance:* tests: map click updates form lat/lng; reverse-geocode call debounced (not on every pixel); category list loaded from API; form posts multipart data with correct field names; 404 response renders friendly message.
  - *Requirements: 21.1, 6.5, 13.7*

- [x] 22. `web-frontend` — officer and admin pages
  - `OfficerQueuePage`: `GET /api/workflow/queue`; paginated report list.
  - `AdminDepartmentsPage`: list (`GET /api/departments`), create, edit, delete; show 409 message on delete failure.
  - `AdminUsersPage`: table from `GET /api/users`; role and department filters; **create-user form** (full name, email, password, role officer/admin, department chosen from `GET /api/departments`; `POST /api/users`); per-row department selector and activate/deactivate toggle (both via `PATCH /api/users/:id`).
  - `AdminAssignPage` (`/admin/assign/:id`): load report; officer dropdown from `GET /api/users?role=officer&departmentId=<id>`; `POST /api/workflow/reports/:id/assign`; show 409 and 422 messages; redirect to report detail on success.
  - Status transition form on `ReportDetailPage` for officer/admin: show only transitions valid from the current status; require note for Resolved/Rejected; `POST /api/workflow/reports/:id/status`; admin sees an Assign link.
  - *Acceptance:* tests: create-user form posts the correct body; officer dropdown populated; assign form calls correct endpoint; status form blocks empty note; only valid transitions offered.
  - *Requirements: 3.1, 3.2, 11.1–11.5, 12.1, 13.1, 13.5, 20.1*

- [x] 23. `web-frontend` — notifications, analytics, and map pages
  - Notification bell in nav header: `GET /api/notifications/unread-count` on mount and every 30 s while logged in; interval cleared on logout.
  - `NotificationsPage`: `GET /api/notifications`; click marks read via `PATCH /api/notifications/:id/read`.
  - `AnalyticsPage` (officer/admin): filter controls for date range, category, department, status; `GET /api/analytics/summary`; summary cards; Recharts `BarChart` (by status) and `PieChart` (by category); Export PDF and Export XLSX buttons — fetch with token as a blob, extract filename from `Content-Disposition`, trigger download via anchor click with an object URL.
  - `MapViewPage`: `GET /api/geo/markers`; `divIcon` markers with one CSS class per status; popup shows status and category; popup link goes to `/reports/:id`.
  - *Acceptance:* tests: polling interval set to 30 000 ms and cleared on logout; export triggers blob download with filename; marker rendered with correct CSS class per status; summary cards render from a mocked response.
  - *Requirements: 21.2, 22.1, 22.2, 23.1–23.3*

- [x] 24. Complete and verify `docker-compose.yml`
  - Confirm the file defines all eleven components plus an optional `load-tools` service under `profiles: [tools]` (built from `scripts/`, on the same Docker network, with `DATABASE_URL` vars for seeding).
  - Every backend service: `build: { context: ., dockerfile: services/<name>/Dockerfile }`; its own `environment:` block (only the variables it needs — no `env_file`); `depends_on` healthy postgres and rabbitmq; `wget` healthcheck (`interval: 10s`, `retries: 5`).
  - `api-gateway`: `nginx:alpine`; config mounted read-only; port `8080:80`; `depends_on` all six backend services at `service_healthy`.
  - `web-frontend`: `build: { context: ./web-frontend, args: { VITE_API_BASE_URL: http://localhost:8080 } }`; ports `3000:8080`.
  - Postgres port NOT published to the host.
  - Named volumes: `pgdata`, `issue-photos`, `jwt-keys`.
  - *Acceptance:* `docker compose config` validates without errors; `docker compose down -v && docker compose up --build -d` brings all containers to running/healthy; `docker compose ps` shows all 11 healthy; `grep -n env_file docker-compose.yml` finds nothing.
  - *Requirements: 28.1–28.6, 30.7, 30.2*

- [x] 25. Lint and coverage gate
  - Each backend service's `package.json` has Jest config with `testTimeout: 60000`, `collectCoverageFrom: ['src/services/**/*.js']`, and `coverageThreshold: { global: { lines: 70 } }`. Libs use `src/**/*.js`. Business logic lives in `src/services/`; controllers stay thin.
  - Root `npm test` runs lint first (`npm run lint`), then all workspace tests with coverage; exits non-zero on lint error or coverage below 70%.
  - Fill any remaining endpoint coverage gaps: every endpoint has success, 400, 422, 401, 403, and 404 tests where applicable; 503 tests for issue-service (geo unreachable) and workflow-service (issue-service unreachable on assign); `jest-openapi` contract test per endpoint; event payload tests against `libs/event-contracts` schemas.
  - Add `vitest run --coverage` to `web-frontend/package.json` test script.
  - *Acceptance:* `npm test` exits 0; temporarily deleting one test file triggers a coverage failure; introducing a lint error triggers a lint failure.
  - *Requirements: 27.1–27.3, 27.8–27.10, 30.8*

- [x] 26. Integration tests (standalone package `tests/integration`)
  - `package.json` deps: `jest`, `testcontainers`, `amqplib`, `pg`, `axios`.
  - Setup: Testcontainers Postgres and RabbitMQ (mount `rabbitmq/definitions.json`); create `workflow_db` and `notification_db`; a stub JWKS HTTP server using `makeTestKeys()`; start workflow-service and notification-service in-process via their `start(config)` exports.
  - Seed state through real events: publish `user.registered` for a citizen and an officer; `report.submitted`; insert a current assignment directly into `workflow_db` to reach `Assigned`.
  - **Test A** (TST-04 chain): officer calls `POST /workflow/reports/:id/status` → `InProgress`, gets 200; poll `GET /notifications` for the citizen (up to 10 s via `waitFor`); assert a `report.status_changed` notification exists.
  - **Test B** (producer contract): outbox payload written by the status call validates against `report.status_changed.v1.json` and has `viaAssignment: false`.
  - **Test C** (redelivery): publishing the same envelope twice → one notification row.
  - **Test D** (DLQ): a malformed envelope published to `notification.report.status_changed` ends in `notification.dlq`; no handler ran.
  - *Acceptance:* `npm run test:integration` passes on a machine with Docker.
  - *Requirements: 27.4, 25.3–25.5*

- [x] 27. End-to-end tests (standalone package `tests/e2e`)
  - `package.json` deps: `jest`, `axios`, `form-data`.
  - Helpers: `waitFor(fn, { timeout: 15000, interval: 1000 })` for eventual consistency; Mailpit client over `http://localhost:8025/api/v1`; a small valid PNG generated in-process.
  - All calls go through `http://localhost:8080`.
  - `primary-scenario.test.js` (Req 27.5):
    1. Admin logs in with seeded credentials.
    2. Admin reads departments, picks Roads.
    3. Admin creates an officer in Roads via `POST /api/users`; waits up to 15 s for the officer to appear in workflow's `officers` table (poll `GET /api/workflow/queue` as the officer to confirm).
    4. Citizen registers; Mailpit shows the welcome email.
    5. Citizen submits a report with a small PNG photo and coordinates; `GET /api/reports/:id` → `Submitted`; Mailpit shows confirmation email.
    6. Admin assigns the report to Roads and the officer (retry up to 15 s if 422, because officer populates via event); officer and citizen notifications appear in `GET /api/notifications`.
    7. Officer transitions to `InProgress`, then `Resolved` with a note; citizen has a Resolved notification; `GET /api/reports/:id` → `Resolved`.
    8. Citizen calling `POST /api/workflow/reports/:id/status` → 403.
    9. Admin `GET /api/analytics/summary` counts ≥1 resolved report.
    10. Admin `GET /api/analytics/export?format=pdf` → response starts with `%PDF`, non-empty.
    11. Admin `GET /api/analytics/export?format=xlsx` → response starts with `PK` (zip magic bytes), non-empty.
  - `resilience.test.js`: citizen exists and is logged in; `docker compose stop notification-service`; citizen submits a report → 201; `docker compose start notification-service`; citizen's submission notification appears within 60 s via `waitFor`.
  - *Acceptance:* `npm run test:e2e` passes against a fresh `docker compose up --build`.
  - *Requirements: 27.5, 27.6, 30.4*

- [x] 28. NFR-05 seed and load check
  - `scripts/seed-load.js` (runs in `load-tools` container): one `INSERT … SELECT … FROM generate_series(1, 10000)` into `issue_db.reports` (random citizen from a pool of 50, random category, random status, coordinates inside bbox, `created_at` spread over 90 days); matching rows into `analytics_db.report_facts`.
  - `scripts/load-check.js`: logs in as the seeded admin at `http://api-gateway/api/auth/login`; sends 200 requests each to `GET /api/reports?page=1&limit=20` and `GET /api/analytics/reports?page=1&limit=20` with concurrency 20; prints p95; exits non-zero if either p95 > 500 ms.
  - `scripts/Dockerfile`: `node:20-alpine`; installs `pg` and `axios`.
  - *Acceptance:* `npm run seed:load` completes in under 30 s; `npm run load:check` reports p95 ≤ 500 ms on both endpoints.
  - *Requirements: 30.5, 30.5a*

- [x] 29. Documentation and final verification
  - `docs/REUSE.md`: every reused component with purpose and integration interface: Nginx, RabbitMQ, PostgreSQL, PostGIS, Mailpit, Leaflet, react-leaflet, OpenStreetMap tiles, Nominatim, `amqplib`, `ajv`, `ajv-formats`, `jwks-rsa`, `jsonwebtoken`, `bcryptjs`, `multer`, `sharp`, `bottleneck`, `nodemailer`, `pdfkit`, `exceljs`, `pino`, `zod`, `swagger-ui-express`, Recharts, Testcontainers, `fast-check`, Jest, Supertest, `jest-openapi`, Vitest.
  - `docs/DECISIONS.md`: monorepo + npm workspaces; topic exchange; transactional outbox + `processOnce`; RS256 + JWKS; PostGIS for spatial queries; per-service Postgres ownership (S11); `bcryptjs` over native `bcrypt` (S12); `email_status` column for email reliability separation (S4); `viaAssignment` flag (S3); `is_current` assignments; per-field event timestamps in `report_facts`; `event_at` in `officers` for stale-event guard; public `GET /geo/reverse` (S6); unverified `departmentId` on user creation (record as known limitation); every S1–S14 amendment.
  - `docs/diagrams/component-diagram.puml`: all 11 components, lollipop provided interfaces, socket required interfaces, RabbitMQ and PostgreSQL dependencies.
  - `docs/diagrams/deployment-diagram.puml`: containers, published ports, named volumes, Docker bridge network.
  - `docs/diagrams/sequence-status-change.puml`: officer → gateway → workflow-service → outbox → relay → RabbitMQ → notification-service → SMTP → Mailpit.
  - Finish `README.md` (setup, env reference, test commands, demo credentials `admin@civiclink.local / Admin1234!`, Swagger UI URLs `/docs/<service>/`).
  - *Acceptance:* all `.puml` files render with the PlantUML CLI; `README.md` contains `admin@civiclink.local / Admin1234!`; from a fresh clone, `cp .env.example .env && docker compose up --build` reaches a healthy stack; then `npm test`, `npm run test:integration`, `npm run test:e2e`, and `npm run load:check` all pass.
  - *Requirements: 29.1–29.6, 26.1, 26.2*

- [x] 30. UI design system — tokens, glass surfaces, navigation, and ⌘K
  - Install `clsx` and `tailwind-merge`; add a `cn(...classes)` helper to `src/utils/cn.js`.
  - Configure `tailwind.config.js` with the design tokens from the Visual Design System section of `design.md` (brand colours, surface/frosted, ink palette, status colours, `backdropBlur.glass`, and shadow variants).
  - Add `src/styles/glass.css` with the `.glass` utility class (backdrop-filter, background, border, shadow) and import it in `src/main.jsx`.
  - Add a fixed background gradient layer (`from-blue-50 via-white to-indigo-50`, `radial-gradient`, `fixed inset-0 -z-10`) to the root layout component.
  - Implement the grouped, icon-labelled, collapsible sidebar (`src/components/Sidebar.jsx`):
    - Four groups (REPORTS, WORK, ADMIN, SYSTEM) with group labels; each item has a Heroicons outline SVG and a text label.
    - 240 px on `lg:`, 64 px icon-rail on `md:`, bottom sheet on `< md:`.
    - Active-item highlight (`bg-brand-light text-brand font-medium rounded-lg`); hover transition 150 ms.
    - Groups not applicable to the current role are not rendered.
  - Replace the existing top-bar search input with the `⌘K` pill widget (`src/components/SearchWidget.jsx`): pill button, platform-aware shortcut label (`⌘K` / `Ctrl K`).
  - Implement the Quick Actions modal (`src/components/QuickActionsModal.jsx`):
    - Opens on `⌘K` / `Ctrl K` keydown (global `useEffect`) or on widget click.
    - `.glass` surface, `max-w-xl`, slide-down + fade-in 150 ms animation.
    - Autofocused text input; two sections: RECENT (last 5 reports from already-loaded list) and QUICK ACTIONS (New Report `⌘N`, Map `⌘M`, Notifications `⌘⇧N`).
    - Real-time client-side filtering of both sections (300 ms debounce on input).
    - Keyboard navigation: arrow keys move selection, `Enter` activates, `Escape` closes.
    - `⌘N` and `⌘M` shortcuts work while the modal is open.
  - Apply `.glass` to: map overlay panel, notification drawer, analytics filter sheet, `ReportDetailPage` side panel, all modals.
  - *Acceptance:* visual smoke tests (Vitest + `@testing-library/react`): sidebar renders only role-appropriate groups; active route receives the highlight class; `⌘K` keydown opens the modal; `Escape` closes it; arrow-key navigation moves the highlighted row; typing filters the RECENT list; ⌘N triggers navigation to `/reports/new`; `.glass` class is present on the map overlay and notification drawer.
  - *Requirements: 20.1, 20.2, 22.1, 30.9*

- [x] 31. UI polish — primary CTA button, hierarchy, accordions, status badges, and cards
  - Implement `src/components/CtaButton.jsx`:
    - Props: `label` (rest state text), `hoverLabel` (hover state text), `icon` (defaults to PaperAirplaneIcon), `onClick`, `disabled`, `loading`.
    - On `mouseenter` swap label to `hoverLabel` and add `cta-icon-fly` class to the icon; on `mouseleave` revert both.
    - Add the `fly-loop` keyframe animation to `src/styles/glass.css`.
    - Per-form `hoverLabel` values per the design table (Submit → "Send it!", Login → "Let's go!", etc.).
  - Implement `src/components/StatusBadge.jsx`:
    - Pill badge with a coloured dot from the `status` design tokens.
    - `animate-pulse` on the dot for `Submitted` and `Assigned` statuses.
    - Uses `statusLabel` for display text.
  - Apply `StatusBadge` everywhere a report status is displayed (dashboard list, queue, detail page, analytics list, map popup).
  - Implement `src/components/Accordion.jsx` (wraps a `<details>`/`<summary>` with a 200 ms height transition via `max-height` CSS transition).
  - Refactor `ReportDetailPage` hierarchy:
    1. Status badge + primary action (top).
    2. Title, description, category (main content).
    3. Status timeline (always visible, default open).
    4. "Raw coordinates" accordion (collapsed by default).
    5. "Internal IDs" accordion (collapsed by default).
  - Refactor `AdminAssignPage`: department selector and officer dropdown first; "Officer details" accordion second (collapsed by default).
  - Refactor `AnalyticsPage`: filter controls in a "Filters" `Accordion` (expanded on `lg:`, collapsed on `< lg:`).
  - Apply card styles to all list items and summary cards: `bg-surface-frosted glass rounded-2xl px-5 py-4 shadow-card hover:shadow-panel transition-shadow duration-150`.
  - *Acceptance:* visual smoke tests: `CtaButton` has the rest-state label on initial render; `mouseenter` swaps the label and adds `cta-icon-fly`; `mouseleave` reverts; `StatusBadge` renders the correct colour class and dot pulse for `Submitted`; `Accordion` toggles the `open` attribute on click; `ReportDetailPage` renders sections in the correct order; "Raw coordinates" is collapsed on mount.

---

## Definition of done

- [x] All 31 tasks checked off with passing acceptance criteria.
- [x] Amendments S1–S14 applied to `requirements.md` and `design.md`.
- [x] No service imports another service's source code; each service connects only via its own database role.
- [x] Every backend service has `openapi.yaml`, Swagger UI at `/docs`, JSON logs with correlation IDs, and `GET /health`.
- [x] Stopping `notification-service` does not break report submission; notifications arrive after restart.
- [x] Course checklist: ≥5 components, provided/required interfaces documented, reuse documented, composition through gateway and events, integration and unit tests, independent container deployment.
