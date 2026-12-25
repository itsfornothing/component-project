# Architectural Decision Records

## Decision Log

### ADR-001: Monorepo with npm workspaces

**Context:** Six custom microservices share common concerns (logging, error handling, auth, event schemas).

**Decision:** Use a single Git repository with npm workspaces rooted at the repo root. Shared code lives in `libs/auth-middleware`, `libs/event-contracts`, and `libs/service-kit`.

**Alternatives:** Separate repos per service; polyrepo with a private npm registry.

**Rationale:** Atomic commits across service and library changes; single `npm install` from the root; no need for a private registry during development; Docker build context is the repo root so `libs/` is always visible.

---

### ADR-002: RabbitMQ topic exchange

**Context:** Events need to reach multiple consumers (e.g., `report.submitted` goes to workflow, notification, analytics, and geo services).

**Decision:** Use a single durable topic exchange (`civiclink.events`). Each consumer binds a durable queue keyed by `<service>.<routingKey>`.

**Alternatives:** Direct exchange per consumer; fanout exchange per event type.

**Rationale:** Topic exchange supports wildcard bindings and is extensible; a single exchange keeps topology simple; durable queues survive broker restarts.

---

### ADR-003: Transactional outbox + `processOnce`

**Context:** Services need at-least-once event delivery without distributed transactions.

**Decision:** Each publishing service writes the event to a local `outbox` table in the same DB transaction as the business write. A relay loop reads unsent rows and publishes with RabbitMQ publisher confirms. Consumers use `processOnce` (insert into `processed_events` in the same transaction as the side-effect) for idempotency.

**Alternatives:** Publish synchronously to RabbitMQ inside the transaction (risks partial failure); CDC with Debezium (adds operational complexity).

**Rationale:** Guarantees at-least-once delivery without a distributed transaction; simple to implement and test; `processOnce` makes consumers safe under redelivery.

---

### ADR-004: RS256 JWT + JWKS (S1)

**Context:** Auth tokens must be verifiable by all services without calling auth-service on every request.

**Decision:** auth-service generates an RSA-2048 key pair on first start and signs tokens with RS256. The public key is exposed at `GET /.well-known/jwks.json`. All services use `libs/auth-middleware` which fetches and caches the key set via `jwks-rsa`.

**Alternatives:** HS256 shared secret; asymmetric ECDSA.

**Rationale:** RS256 avoids distributing a shared secret; JWKS is a standard; `jwks-rsa` handles caching and rotation; algorithm is pinned to prevent downgrade attacks.

---

### ADR-005: PostGIS for spatial queries

**Context:** `geo-service` must perform proximity queries and store geographic point data.

**Decision:** Use PostGIS extension on the `geo_db` PostgreSQL instance. Store locations as `GEOGRAPHY(Point,4326)` and use `ST_DWithin` for proximity queries.

**Alternatives:** Store latitude/longitude as numerics and compute distance in application code; use a dedicated spatial store (e.g., Elasticsearch geo).

**Rationale:** PostGIS is well-integrated with PostgreSQL; `ST_DWithin` on a GIST index is correct and fast; avoids adding a separate data store.

---

### ADR-006: Per-service Postgres ownership (S11)

**Context:** Course requirement: no cross-service database access.

**Decision:** `db-init/init.sh` creates one PostgreSQL role per service with `LOGIN` and sets each database owner to that role. `REVOKE CONNECT ON DATABASE … FROM PUBLIC` prevents other roles from connecting.

**Alternatives:** Single Postgres user for all services (simplest); row-level security.

**Rationale:** Hard boundary at the database level; satisfies NFR-02; passwords are read from environment variables at runtime so they never appear in source code.

---

### ADR-007: `bcryptjs` over native `bcrypt` (S12)

**Context:** Password hashing is required at a minimum cost factor of 10.

**Decision:** Use `bcryptjs` (pure JavaScript bcrypt implementation).

**Alternatives:** Native `bcrypt` npm package (requires a C++ build toolchain).

**Rationale:** `bcryptjs` works on Alpine Linux without build tools; identical API; sufficient performance for a course project.

---

### ADR-008: `email_status` column for email delivery tracking (S4)

**Context:** Email delivery can fail transiently. Delivery must not block or nack the RabbitMQ message.

**Decision:** Each `notifications` row has an `email_status` column (`pending` → `sent` | `failed`) and `email_attempts`. The RabbitMQ message is acknowledged once the notification row is committed. Email delivery is attempted asynchronously after commit. A background retry job every 60 seconds reattempts rows with `email_status IN ('pending','failed')` and `email_attempts < 10`.

**Alternatives:** Retry via RabbitMQ dead-letter requeue (couples email reliability to message broker state).

**Rationale:** Separating email delivery status from event processing status means a transient SMTP failure never causes a RabbitMQ message to be lost or replayed. The `pending` state also handles the case where `report.submitted` arrives before `user.registered` (contact absent at delivery time).

---

### ADR-009: `viaAssignment` flag on `report.status_changed` (S3)

**Context:** When the assign endpoint auto-transitions a report from `Submitted` or `InProgress` to `Assigned`, it emits both `report.assigned` and `report.status_changed`. Without a flag, notification-service would send two citizen notifications for the same event.

**Decision:** `viaAssignment: boolean` is included in the `report.status_changed` payload. `notification-service` suppresses the citizen notification when `viaAssignment = true`.

**Alternatives:** Use `processed_events` state to deduplicate (order-dependent); always suppress citizen notification on status changes triggered by assignment (would miss legitimate officer-to-officer reassigns).

**Rationale:** Payload-based suppression is not order-dependent and is explicit in the contract.

---

### ADR-010: `is_current` flag on `assignments` table

**Context:** A report can be reassigned multiple times. The officer queue must show only the current assignment.

**Decision:** `assignments.is_current BOOLEAN NOT NULL DEFAULT TRUE`. When a new assignment is inserted, all previous assignments for the same `report_id` are set to `is_current = FALSE`.

**Alternatives:** Delete previous assignment rows; use a latest-assignment view.

**Rationale:** Preserves assignment history; `is_current` index makes queue queries efficient.

---

### ADR-011: Per-field event timestamps in `report_facts` (analytics)

**Context:** Events can arrive out of order. A `report.status_changed` event arriving after a later one must not overwrite the more-recent status.

**Decision:** `report_facts` has three timestamp columns: `submitted_event_at`, `status_event_at`, `assignment_event_at`. Each upsert uses `WHERE report_facts.<field>_event_at IS NULL OR report_facts.<field>_event_at < EXCLUDED.<field>_event_at`.

**Alternatives:** Single `updated_at` column; last-write-wins; application-level ordering.

**Rationale:** Per-field timestamps allow each event type to independently guard its own fields without needing a global ordering. This is correct for concurrent, out-of-order delivery.

---

### ADR-012: `event_at` in `officers` table for stale-event guard

**Context:** `user.updated` events can arrive out of order in workflow-service's local `officers` table.

**Decision:** `officers.event_at TIMESTAMPTZ` stores the `occurredAt` of the event that last updated the row. Upserts only proceed when `EXCLUDED.event_at > officers.event_at OR officers.event_at IS NULL`.

**Rationale:** Same pattern as `user_contacts.event_at` in notification-service and `report_facts` timestamps in analytics-service. Consistent, easy to reason about.

---

### ADR-013: Public `GET /geo/reverse` endpoint (S6)

**Context:** `issue-service` calls `GET /geo/reverse` server-side to obtain `addressText` for a report. The frontend also calls it during map pin dragging.

**Decision:** `GET /geo/reverse` requires no JWT.

**Alternatives:** Require auth; proxy through issue-service.

**Rationale:** The endpoint returns no PII (only an address string or coordinates). Making it public simplifies the frontend call and avoids forwarding auth tokens between services for a low-risk operation.

---

### ADR-014: Unverified `departmentId` on user creation (known limitation)

**Context:** When an admin creates an officer via `POST /users`, they supply a `departmentId`. auth-service does not verify that this department exists in workflow-service's database.

**Decision:** Accept this as a known limitation. workflow-service's local `officers` table is populated from the `user.registered` event, which carries the unverified `departmentId`.

**Rationale:** Adding a synchronous cross-service call from auth-service to workflow-service on user creation would couple the two services. The alternative (workflow-service rejecting unknown department IDs from events) would create silent data loss. The risk is low: admins are trusted to supply valid department IDs; the assignment validation endpoint returns 422 if the officer's department does not match the target.

---

### ADR-015: notification-service email delivery after `processOnce` commit (S4 — delivery architecture)

**Context:** Email delivery must not block or nack the AMQP message. Delivery can fail transiently and should be retried.

**Decision:** After `processOnce` commits (inserting the notification row and `processed_events` row), email delivery is attempted asynchronously via `setImmediate`. The AMQP handler returns without waiting for email success. A background retry job every 60 seconds picks up `email_status IN ('pending','failed')` rows using `FOR UPDATE SKIP LOCKED`.

**Alternatives:** Synchronous delivery inside the AMQP handler; separate email worker service.

**Rationale:** Decouples message acknowledgement from SMTP availability; eliminates the risk of nacking a message due to SMTP failure; allows the retry job to handle both transient SMTP failures and the case where the recipient's contact record does not yet exist at delivery time.

---

### ADR-016: camelCase API responses in analytics-service (task 17)

**Context:** PostgreSQL column names are snake_case (`report_id`, `department_id`). The OpenAPI spec and the rest of the system use camelCase field names in JSON responses.

**Decision:** The repository layer maps snake_case DB rows to camelCase before returning them to the service layer. The `mapRow` helper in `reportFacts.repository.js` performs this conversion for `listReports` and `listReportsForExport`.

**Alternatives:** Return raw DB rows and map in the controller; use camelCase column aliases in SQL.

**Rationale:** Centralising the mapping in the repository keeps controllers thin and makes the OpenAPI contract straightforward to validate with `jest-openapi`. SQL aliases would add noise to every query.

---

### ADR-017: analytics-service query service separation (task 17)

**Context:** The analytics query and export logic (pagination, filter building, PDF/XLSX generation) is distinct from the event consumer logic already in `analytics.service.js`.

**Decision:** Introduce `analytics.query.service.js` for the read-path (summary, list, export) and keep `analytics.service.js` for event consumers. The controller delegates to the query service.

**Rationale:** Prevents a single large file; keeps event-handling and query-serving concerns clearly separated; simplifies testing (each module can be tested independently).

---

### ADR-018: `setUnauthorizedHandler` decouples Axios from React Router (task 19 — web-frontend)

**Context:** The Axios response interceptor must redirect to `/login` on HTTP 401, but importing `useNavigate` or React Router directly in `src/services/api.js` would create a React dependency in a plain JS module and would break tests.

**Decision:** `api.js` exports `setUnauthorizedHandler(fn)`. The `AuthProvider` component (which has access to React Router's `navigate` via `useNavigate`) calls `setUnauthorizedHandler(() => { logout(); navigate('/login'); })` inside a `useEffect`. This wires up the redirect without coupling `api.js` to React.

**Rationale:** Keeps `api.js` framework-agnostic; the handler is registered once after the router context is available; 401 from `/auth/login` is explicitly excluded to avoid logout loops on bad credentials.

---

### ADR-019: `VITE_API_BASE_URL` injected as Docker build ARG (task 19 — web-frontend)

**Context:** The gateway URL is baked into the production JS bundle at build time via Vite's `import.meta.env.VITE_API_BASE_URL`. The value must be configurable per deployment without modifying `vite.config.js`.

**Decision:** The Dockerfile declares `ARG VITE_API_BASE_URL` before `RUN npm run build`. The variable is automatically available to `import.meta.env.VITE_API_BASE_URL` during the Vite build (Vite substitutes `VITE_*` env vars at build time). The `docker-compose.yml` passes `args: { VITE_API_BASE_URL: http://localhost:8080 }` for local development.

**Rationale:** No change to `vite.config.js` is needed. The standard Vite `VITE_*` prefix convention handles injection automatically. The ARG is scoped to the build stage and not persisted in the runtime image.

---

### ADR-020: Cross-cutting service standards (task — service standards verification)

**Context:** All six backend services must have consistent observability, documentation, and health check patterns as per Requirements 30.6, 30.4, and 26.1-26.3.

**Decision:** Every backend service (auth-service, issue-service, geo-service, workflow-service, notification-service, analytics-service) implements:

1. An `openapi.yaml` file in the service root documenting all endpoints
2. Swagger UI mounted at `GET /docs` using `swagger-ui-express`
3. JSON structured logging via `pino` from `libs/service-kit` with the `logger(serviceName)` factory
4. Correlation ID middleware via `correlationId()` from `libs/service-kit` that reads/generates `X-Correlation-ID` headers
5. A `GET /health` endpoint returning `{ status: 'ok' }` via `healthRouter()` from `libs/service-kit`

**Verification:** A verification script (`scripts/verify-service-standards.js`) checks each service for these components and confirms they are correctly wired up in the Express app.

**Alternatives:**

- Different documentation strategies per service (Swagger, Postman, raw markdown)
- Text-based logging with custom formatting
- Service-specific health check implementations

**Rationale:**

- Standardizing on `libs/service-kit` eliminates duplication and ensures consistent patterns
- `pino` JSON logs are machine-parsable and integrate well with log aggregation systems
- Correlation IDs enable distributed tracing across service boundaries
- OpenAPI provides machine-readable API documentation that can be tested with `jest-openapi`
- Swagger UI gives developers and testers immediate interactive API exploration without needing external tools
- The `/health` endpoint enables Docker healthchecks and orchestrator liveness probes
- Consistent patterns reduce cognitive load when moving between services
