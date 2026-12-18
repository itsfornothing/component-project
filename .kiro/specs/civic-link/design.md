# Design Document

## Overview

CivicLink is a loosely coupled microservice system built with **additive composition** and **event-driven interaction**. Synchronous calls flow through an API gateway (Nginx). Asynchronous cross-service communication uses a RabbitMQ topic exchange. Each service owns exactly one PostgreSQL database and is deployed as an independent Docker container. Two shared npm workspace libraries (`libs/auth-middleware`, `libs/event-contracts`) may be imported by any service, plus `libs/service-kit` for cross-cutting concerns (logging, correlation IDs, error handling, health routes, migrations, HTTP client, test utilities). No service may import code from another service.

The system fulfils the university Software Component Design course requirements by demonstrating: five or more components, documented provided/required interfaces, mandatory reuse of existing software, component composition, integration testing, and independent container-based deployment.

---

## Architecture

### Component Inventory

| ID | Component | Type | Internal Port | Technology |
|---|---|---|---|---|
| C1 | `api-gateway` | Reused (Nginx) | 80 (published as 8080:80) | Nginx config |
| C2 | `auth-service` | Custom | 3001 | Node 20, Express |
| C3 | `issue-service` | Custom | 3002 | Node 20, Express, Multer, Sharp |
| C4 | `geo-service` | Custom | 3003 | Node 20, Express, PostGIS |
| C5 | `workflow-service` | Custom | 3004 | Node 20, Express |
| C6 | `notification-service` | Custom | 3005 | Node 20, Express, Nodemailer |
| C7 | `analytics-service` | Custom | 3006 | Node 20, Express, PDFKit, ExcelJS |
| C8 | `web-frontend` | Custom | 8080 (published as 3000:8080) | React 18, Vite, react-leaflet, Recharts |
| C9 | `rabbitmq` | Reused | 5672 / 15672 | RabbitMQ management image |
| C10 | `postgres` | Reused | 5432 | PostGIS-enabled PostgreSQL image |
| C11 | `mailpit` | Reused | 1025 / 8025 | Mailpit SMTP catcher |

**Shared libraries (npm workspaces):**

- `libs/auth-middleware` — Express middleware; verifies RS256 JWTs by fetching JWKS from auth-service and caches the key set; enforces role checks. Pins `algorithms: ['RS256']`.
- `libs/event-contracts` — JSON Schema definitions for every event envelope and payload; `enqueue(client, routingKey, data)` (validate, mint eventId, insert outbox row in caller's transaction); `startRelay({ pool, connection, serviceName })` (shared publisher loop, publisher confirms, ordered by bigserial id); `consume({ connection, service, routingKey, handler })` (topology assertion, envelope validation, retry-by-republish with `x-retry`, DLQ after three failures); `processOnce(pool, envelope, fn)` (processed_events guard + side-effect in one transaction). Outbox DDL exported as `OUTBOX_DDL`. Topology constant `TOPOLOGY` lists all 15 consumer queues and 5 DLQs for predeclaration.
- `libs/service-kit` — JSON structured logging (`pino`), correlation-ID middleware, shared error handler (400 for malformed requests, 422 for validation errors, 500 otherwise), `healthRouter()` serving `GET /health`, `httpClient({ baseURL, timeoutMs })` forwarding `X-Correlation-ID` and optional `Authorization`, `runMigrations(pool, dir)` applying `.sql` files idempotently, `connectWithBackoff(fn)` for Postgres and RabbitMQ startup, test utilities (`startPostgres({ postgis })`  returning `{ pool, url, stop }`).

### Provided and Required Interfaces

| Component | Provides | Requires |
|---|---|---|
| auth-service | REST `IAuth` (register, login, users, JWKS); events `user.registered`, `user.updated` | none |
| issue-service | REST `IReports` (reports CRUD, categories, photos); event `report.submitted`; consumes `report.status_changed`, `report.assigned` | `IGeo.validate` (REST), JWKS from auth |
| geo-service | REST `IGeo` (validate, nearby, reverse, markers); consumes `report.submitted`, `report.status_changed` | Nominatim public HTTP API (cached) |
| workflow-service | REST `IWorkflow` (departments, assign, status, history, queue); events `report.assigned`, `report.status_changed`; consumes `report.submitted`, `user.registered`, `user.updated` | `IReports.get` (REST), JWKS from auth |
| notification-service | REST `INotifications` (list, unread-count, mark-read); consumes `report.submitted`, `report.assigned`, `report.status_changed`, `user.registered`, `user.updated`; sends SMTP | JWKS from auth, SMTP |
| analytics-service | REST `IAnalytics` (summary, list, export); consumes all report events | JWKS from auth |
| web-frontend | UI (all pages) | All REST interfaces via gateway |

### System Interaction Diagram

```mermaid
flowchart LR
  FE[web-frontend :3000] --> GW[api-gateway :8080]
  GW --> AUTH[auth-service :3001]
  GW --> ISS[issue-service :3002]
  GW --> GEO[geo-service :3003]
  GW --> WF[workflow-service :3004]
  GW --> NOT[notification-service :3005]
  GW --> AN[analytics-service :3006]

  ISS -- REST POST /geo/validate --> GEO
  WF -- REST GET /reports/:id --> ISS

  ISS -- report.submitted --> MQ[(RabbitMQ)]
  WF -- report.assigned\nreport.status_changed --> MQ
  AUTH -- user.registered\nuser.updated --> MQ

  MQ -- report.submitted --> WF
  MQ -- report.submitted --> NOT
  MQ -- report.submitted --> AN
  MQ -- report.submitted --> GEO

  MQ -- report.assigned --> NOT
  MQ -- report.assigned --> AN
  MQ -- report.assigned --> ISS

  MQ -- report.status_changed --> NOT
  MQ -- report.status_changed --> AN
  MQ -- report.status_changed --> ISS
  MQ -- report.status_changed --> GEO

  MQ -- user.registered --> NOT
  MQ -- user.updated --> NOT
  MQ -- user.registered --> WF
  MQ -- user.updated --> WF
```

### Status State Machine

```mermaid
stateDiagram-v2
  [*] --> Submitted
  Submitted --> Assigned
  Submitted --> Rejected
  Assigned --> InProgress
  Assigned --> Rejected
  InProgress --> Resolved
  InProgress --> Assigned : reassign
  Resolved --> [*]
  Rejected --> [*]
```

---

## Components and Interfaces

### API Gateway (C1)

Nginx is configured to proxy-pass based on URI prefix. No authentication logic runs in the gateway; that is left to individual services using `libs/auth-middleware`.

**Route table:**

The gateway strips only the `/api` prefix before forwarding, so upstream services receive paths starting with the service-segment (e.g. `/auth/login`, `/reports/123`). The `/.well-known/` prefix is forwarded unchanged.

Swagger UI requires special handling because `/api/*/docs` does not match a simple prefix rule. Each service's Swagger UI is reachable via `/docs/<service>/` (e.g. `/docs/auth/`), which the gateway rewrites to `/docs` on the upstream service using a regex location block. This keeps Swagger routes separate from the `/api/*` prefix space.

| Incoming prefix | Upstream | Strip rule |
|---|---|---|
| `/api/auth/` | `auth-service:3001` | strip `/api` |
| `/api/users/` | `auth-service:3001` | strip `/api` |
| `/.well-known/` | `auth-service:3001` | no strip |
| `/api/reports/` | `issue-service:3002` | strip `/api` |
| `/api/categories/` | `issue-service:3002` | strip `/api` |
| `/api/geo/` | `geo-service:3003` | strip `/api` |
| `/api/departments/` | `workflow-service:3004` | strip `/api` |
| `/api/workflow/` | `workflow-service:3004` | strip `/api` |
| `/api/notifications/` | `notification-service:3005` | strip `/api` |
| `/api/analytics/` | `analytics-service:3006` | strip `/api` |
| `/docs/<service>/` | respective service | rewrite to `/docs` (regex location) |

CORS headers permitting `http://localhost:3000` are added by the gateway for all routes.

---

### auth-service (C2)

**REST endpoints:**

| Method | Path | Auth | Description |
|---|---|---|---|
| POST | `/auth/register` | none | Citizen self-registration |
| POST | `/auth/login` | none | Returns `{ token, user }` |
| GET | `/auth/me` | any role | Current user profile |
| GET | `/users` | admin | Paginated user list |
| POST | `/users` | admin | Create officer or admin |
| PATCH | `/users/:id` | admin | Update role, departmentId, isActive |
| GET | `/.well-known/jwks.json` | none | RS256 public key set |
| GET | `/health` | none | Liveness: `{ status: "ok" }` |
| GET | `/docs` | none | Swagger UI |

> **Route note:** `GET /users` is reachable externally as `GET /api/users/` (the gateway strips `/api`). Requirements 3.7 and 24.3 both use this path. `GET /users` supports `role` and `departmentId` query filters so the assignment UI can list a department's officers.

**Key implementation details:**

- Generates an RSA-2048 key pair on first start; persists private/public PEM files at paths given by `JWT_PRIVATE_KEY_PATH` and `JWT_PUBLIC_KEY_PATH`.
- Signs JWTs with RS256 using `jsonwebtoken`. Claims: `{ sub: userId, role, departmentId }`, `exp: 1h`.
- JWKS endpoint built from the public key using the `jwks-rsa` compatible format (`kid`, `kty`, `use`, `n`, `e`).
- Password hashing: `bcryptjs` (bcrypt-compatible pure-JS implementation, no native build required on Alpine). Minimum cost factor 10.
- Input validation via `zod` on all POST/PATCH bodies.
- Publishes `user.registered` and `user.updated` via `libs/event-contracts`.
- `user.updated` is published whenever `department_id`, `role`, or `is_active` changes via `PATCH /users/:id`.
- Seed admin: on startup, checks for existing admin; if absent, inserts one using `ADMIN_EMAIL` / `ADMIN_PASSWORD`.

---

### issue-service (C3)

**REST endpoints:**

| Method | Path | Auth | Description |
|---|---|---|---|
| POST | `/reports` | citizen | Multipart/form-data report creation (admin not permitted; see Req 5.1) |
| GET | `/reports` | any role | Role-scoped list with filters + pagination |
| GET | `/reports/:id` | owner, officer, admin | Report detail |
| GET | `/reports/:id/photo` | owner, officer, admin | Original + thumbnail |
| GET | `/categories` | none | Seed category list |
| GET | `/health` | none | Liveness |
| GET | `/docs` | none | Swagger UI |

**Key implementation details:**

- Photo handling: `multer` for upload; `sharp` to strip EXIF metadata and generate a 200×200 thumbnail; both stored on a named Docker volume at `/app/uploads/{reportId}/`. Magic-byte inspection rejects non-JPEG/PNG files before they reach `sharp`; files over 5 MB are rejected by `multer` limits.
- `GET /reports/:id/photo` serves the original by default; `?size=thumb` returns the thumbnail.
- Before saving a report, calls `POST ${GEO_SERVICE_URL}/geo/validate` with `{ latitude, longitude }` via `httpClient` with a 2 s timeout. If `valid: false`, returns 422. If the Geo_Service is unreachable or times out, returns 503.
- Calls `GET ${GEO_SERVICE_URL}/geo/reverse` (public endpoint, no auth forwarding needed) with a 2 s timeout to obtain `addressText`; stores null on any failure.
- Uses `libs/auth-middleware` to enforce role checks. Officers' department scope is filtered via the `department_id` column, which is updated when `report.assigned` events are consumed (storing `department_id` and `officer_id`).
- `report.submitted` published after successful DB insert.
- Consumes `report.status_changed` to update local `status` and `status_event_at` only when the event's `occurredAt` is newer than the stored `status_event_at`.
- Consumes `report.assigned` to update local `department_id`, `officer_id`, and `assignment_event_at` only when the event's `occurredAt` is newer than the stored `assignment_event_at`.
- Pagination default: `page=1, limit=20`.

---

### geo-service (C4)

**REST endpoints:**

| Method | Path | Auth | Description |
|---|---|---|---|
| POST | `/geo/validate` | none (service-to-service) | Coordinate range + bbox check |
| GET | `/geo/nearby` | any | PostGIS `ST_DWithin` query |
| GET | `/geo/reverse` | none (public) | Nominatim with cache |
| GET | `/geo/markers` | none (public) | Lightweight marker data |
| GET | `/health` | none | Liveness |
| GET | `/docs` | none | Swagger UI |

**Key implementation details:**

- PostGIS queries use `pg` driver. `report_locations` table has a `GEOGRAPHY(Point,4326)` column indexed with `CREATE INDEX ON report_locations USING GIST(geom)`.
- Nominatim calls are wrapped in a rate limiter (1 req/s via `bottleneck`). Results cached in `geocode_cache` keyed on `${lat},${lng}` rounded to 5 decimal places. `GET /geo/reverse` is public (no JWT required); it exposes no PII and is called server-side by issue-service. All Nominatim HTTP calls enforce a 2-second timeout.
- If Nominatim is unavailable or rate-limited, the reverse endpoint returns the coordinates formatted as a string (e.g. `"12.3456, 78.9012"`) rather than failing.
- `SERVICE_AREA_BBOX` env var format: `minLng,minLat,maxLng,maxLat`. Defaults to `-180,-90,180,90` (whole world).
- Consumes `report.submitted` to insert `report_locations` rows with `category` and initial `status = 'Submitted'`.
- Consumes `report.status_changed` to update the `status` field on matching `report_locations` rows. Uses `INSERT … ON CONFLICT (report_id) DO UPDATE` (upsert) so that a `status_changed` event arriving before `report.submitted` creates the row rather than silently affecting 0 rows. Fields not present in `status_changed` (e.g. `geom`, `category`) default to NULL and are filled when `report.submitted` arrives.
- `GET /geo/markers` requires no JWT and returns only `reportId`, `latitude`, `longitude`, and `status` — no `citizen_id` or other PII. Results are capped at 500 rows by default (`limit` query param, max 500). Reports with status `Rejected` are excluded from marker results, as they are closed and their detail pages return 404/403 to non-owners.

---

### workflow-service (C5)

**REST endpoints:**

| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/departments` | any | List departments |
| POST | `/departments` | admin | Create department |
| PATCH | `/departments/:id` | admin | Update department |
| DELETE | `/departments/:id` | admin | Delete department |
| POST | `/workflow/reports/:id/assign` | admin | `{ departmentId, officerId? }` |
| POST | `/workflow/reports/:id/status` | officer, admin | `{ toStatus, note? }` |
| GET | `/workflow/reports/:id/history` | owner, officer, admin | Status timeline |
| GET | `/workflow/queue` | officer | Officer's work queue |
| GET | `/health` | none | Liveness |
| GET | `/docs` | none | Swagger UI |

**Key implementation details:**

- State machine implemented as a pure transition map:
  ```js
  const TRANSITIONS = {
    Submitted: ['Assigned', 'Rejected'],
    Assigned:  ['InProgress', 'Rejected'],
    InProgress:['Resolved', 'Assigned'],
  };
  ```
  `Assigned→Assigned` is not allowed via `POST /workflow/reports/:id/status`. Reassignment (creating a new assignment record) goes through `POST /workflow/reports/:id/assign` only. `InProgress→Assigned` is valid via the status endpoint (returns the report to Assigned without a new assignment record, publishes `report.status_changed` with `viaAssignment: false`). The assign endpoint publishes `report.status_changed` with `viaAssignment: true` whenever it changes the status.
- Admins may trigger any valid transition regardless of department assignment; officers may only transition reports assigned to their officer ID or department.
- **Department-data authority:** JWT `departmentId` claims are used by read-only scoping in Issue_Service and Analytics_Service (acceptable because those services only filter, not enforce access control). Workflow_Service uses its local `officers` table (populated from events) as the authoritative source for assignment validation and queue fan-out. This avoids acting on a stale JWT claim that may be up to one hour old. Assigning to an officer who is inactive (`is_active = false`) or whose `department_id` does not match the target department returns HTTP 422.
- `Resolved` and `Rejected` require a non-empty `note`.
- Attempting to assign a `Resolved` or `Rejected` report returns 409.
- Deleting a department that has active assignments or officer users referencing it returns 409.
- Assignment endpoint fetches the report from Issue_Service via `GET ${ISSUE_SERVICE_URL}/reports/:id`, forwarding the admin's JWT in the `Authorization` header, to confirm the report exists before creating the assignment. `INSERT INTO report_cache … ON CONFLICT DO NOTHING` from that response before taking the row lock — locking a non-existent row serializes nothing. If Issue_Service returns 404, the assign endpoint returns 404. If Issue_Service returns 503 or is unreachable, the assign endpoint returns 503.
- Publishes `report.assigned` on assignment. If the report status was `Submitted` or `InProgress`, also auto-publishes `report.status_changed` with `viaAssignment: true`. When the status is already `Assigned`, publishes only `report.assigned`. The `viaAssignment: true` flag signals Notification_Service to suppress the duplicate citizen notification (S3).
- Consumes `report.submitted` → inserts `report_cache` row.
- Consumes `user.registered` → if `role = 'officer'`, inserts a row into the local `officers` table with `userId`, `departmentId`, and `isActive = true`. Without this, an officer created with a department never appears in the local mapping because `user.registered` is emitted on account creation, not `user.updated`.
- Consumes `user.updated` → upserts the matching row in the `officers` table (updating `departmentId` and `isActive`), keeping permission checks and queue filtering accurate.
- Officer `queue` endpoint joins `assignments` with `report_cache`, using only the current assignment per report. Add an `is_current BOOLEAN NOT NULL DEFAULT TRUE` column to `assignments`; set it to `FALSE` on all previous rows for a report when a new assignment is created. Filter: `is_current = TRUE AND (officer_id = req.user.sub OR (officer_id IS NULL AND department_id = req.user.departmentId))`.
- Status transitions use `SELECT … FOR UPDATE` on the `report_cache` row to prevent concurrent conflicting transitions. `report_cache` is the authoritative status for the state machine within workflow-service.

---

### notification-service (C6)

**REST endpoints:**

| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/notifications` | any | Own notifications, ordered by `created_at DESC` |
| GET | `/notifications/unread-count` | any | `{ count }` |
| PATCH | `/notifications/:id/read` | any | Mark notification read |
| GET | `/health` | none | Liveness |
| GET | `/docs` | none | Swagger UI |

**Key implementation details:**

- `user_contacts` is populated from `user.registered` events and kept current by `user.updated` events (updating email, role, departmentId, and isActive). Inactive users (`is_active = false`) are excluded from department-level fan-out when sending notifications.
- Knowing whether to email a specific officer or all department officers is determined by the `officerId` field in `report.assigned`: if present, email that officer only; if absent, query `user_contacts` for all officers with matching `departmentId`.
- `report.status_changed` consumer: insert citizen notification only when `viaAssignment` is `false` (S3). When `viaAssignment` is `true`, suppress the citizen notification entirely because the concurrent `report.assigned` event already notifies the citizen. This check is payload-based and therefore not order-dependent.
- `nodemailer` transport points to `mailpit:1025` in development (no auth, no TLS).
- Templates are plain text files: `templates/report.submitted.txt`, `templates/report.assigned.officer.txt`, etc. Template variables are replaced via simple `{{variable}}` string substitution.
- Retry logic: a failed email delivery is retried up to 3 times with 1 s, 2 s, 4 s exponential backoff, incrementing `email_attempts`. After 3 failures the `email_status` column is set to `failed` and the notification is retried later by the background retry job. The RabbitMQ message is acknowledged (not nack'd) once the notification row and `processed_events` row are committed. Email delivery never blocks or nacks the event consumer.
- Idempotency: handled via the `processed_events` table (same transaction as side-effect writes, using `processOnce`). The `notifications.event_id` column records which envelope triggered each row; a `UNIQUE (event_id, recipient_user_id)` constraint enforces one row per (event, recipient).
- Email retry and status tracking: `notifications.email_status` starts as `pending`. On successful delivery it is set to `sent`; after three failed retries (`email_attempts = 3`) it is set to `failed`. A background retry job every 60 seconds reattempts rows with `email_status IN ('pending', 'failed')` and `email_attempts < 10`, claimed with `FOR UPDATE SKIP LOCKED`. `pending` rows arise when a contact does not yet exist in `user_contacts` (e.g. `report.submitted` arrives before `user.registered`) and are retried until the contact appears. Email failures never nack the RabbitMQ message.

---

### analytics-service (C7)

**REST endpoints:**

| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/analytics/summary` | officer, admin | Aggregated stats with filters |
| GET | `/analytics/reports` | officer, admin | Paginated report facts list |
| GET | `/analytics/export?format=pdf\|xlsx` | officer, admin | File download |
| GET | `/health` | none | Liveness |
| GET | `/docs` | none | Swagger UI |

**Key implementation details:**

- `report_facts` rows are built purely from events:
  - `report.submitted` → upsert row; set `category`, `created_at`, `latitude`, `longitude`, `submitted_event_at = occurredAt`; skip each field if already set by a more-recent event (compare via `submitted_event_at`).
  - `report.assigned` → upsert row; set `department_id`, `department_name`, `assigned_at`, `assignment_event_at = occurredAt` only if `occurredAt > assignment_event_at` (or `assignment_event_at IS NULL`).
  - `report.status_changed` → upsert row; set `status`, and `resolved_at` if `toStatus = 'Resolved'`, only if `occurredAt > status_event_at` (or `status_event_at IS NULL`); update `status_event_at`.
- Out-of-order delivery is handled using per-field event timestamps (`submitted_event_at`, `status_event_at`, `assignment_event_at`). Before overwriting a field, the handler checks whether the incoming event's `occurredAt` is later than the stored per-field timestamp. If not, the field is left unchanged. Comparing against `assigned_at` or `resolved_at` alone is insufficient because those are business timestamps, not event arrival order markers.
- All event handlers use `INSERT … ON CONFLICT (report_id) DO UPDATE` (upsert) so that any event type can create the initial row. Fields not carried by the current event type are left unchanged (`COALESCE(EXCLUDED.field, report_facts.field)`).
- Average resolution time: `AVG(resolved_at - created_at)` where `resolved_at IS NOT NULL`, expressed in hours.
- Role scoping: officer's JWT `departmentId` claim is used to add `WHERE department_id = $1` for officers.
- PDF export: `pdfkit` renders a header, filter summary, and a table of rows.
- Excel export: `exceljs` creates a single worksheet with column headers and one row per fact.

---

### web-frontend (C8)

**Technology:** React 18, Vite, React Router v6, react-leaflet 4, Recharts, Tailwind CSS (optional).

**Pages and routes:**

| Route | Component | Allowed roles |
|---|---|---|
| `/login` | LoginPage | public |
| `/register` | RegisterPage | public |
| `/dashboard` | CitizenDashboard | citizen |
| `/reports/new` | NewReportPage | citizen |
| `/reports/:id` | ReportDetailPage | citizen (own), officer, admin |
| `/queue` | OfficerQueuePage | officer |
| `/admin/users` | AdminUsersPage | admin |
| `/admin/departments` | AdminDepartmentsPage | admin |
| `/admin/assign/:id` | AdminAssignPage | admin |
| `/analytics` | AnalyticsPage | officer, admin |
| `/notifications` | NotificationsPage | any |
| `/map` | MapViewPage | any |

**Key implementation details:**

- Auth state stored in React context. JWT decoded client-side for role; stored in `localStorage`.
- All API calls made via an Axios instance whose `baseURL` is `import.meta.env.VITE_API_BASE_URL`.
- `react-leaflet` `MapContainer` with OpenStreetMap tiles (`https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png`). New Report page: `useMapEvents` click handler sets marker; on marker move calls `GET /geo/reverse` to update address text.
- Map View: markers fetched from `GET /geo/markers`; colour-coded by status using Leaflet `divIcon`.
- Notification bell: `useEffect` with `setInterval(30_000)` calling `GET /notifications/unread-count`.
- Analytics charts: Recharts `BarChart` for status distribution; `PieChart` for category breakdown.
- An Axios response interceptor catches HTTP 401 responses globally: clears the JWT from `localStorage`, clears the auth context, and redirects to `/login`. This satisfies Req 20.4.

---

### Web Frontend — Visual Design System

This section specifies the look, hierarchy, and interaction polish. All rules apply on top of Tailwind CSS utility classes. No new npm packages are required beyond what is already listed except `clsx` and `tailwind-merge` for conditional class composition.

#### Design tokens

```js
// tailwind.config.js — extend section
colors: {
  brand:   { DEFAULT: '#2563EB', hover: '#1D4ED8', light: '#EFF6FF' },
  surface: { DEFAULT: '#FFFFFF', frosted: 'rgba(255,255,255,0.65)' },
  ink:     { primary: '#111827', secondary: '#6B7280', muted: '#9CA3AF' },
  status: {
    Submitted:  { bg: '#EFF6FF', text: '#1D4ED8', dot: '#3B82F6' },
    Assigned:   { bg: '#FFF7ED', text: '#C2410C', dot: '#F97316' },
    InProgress: { bg: '#FEFCE8', text: '#854D0E', dot: '#EAB308' },
    Resolved:   { bg: '#F0FDF4', text: '#166534', dot: '#22C55E' },
    Rejected:   { bg: '#FFF1F2', text: '#9F1239', dot: '#F43F5E' },
  },
},
backdropBlur: { glass: '12px' },
boxShadow: {
  glass: '0 4px 24px 0 rgba(0,0,0,0.08), inset 0 1px 0 rgba(255,255,255,0.6)',
  card:  '0 1px 4px 0 rgba(0,0,0,0.06)',
  panel: '0 8px 32px 0 rgba(0,0,0,0.10)',
}
```

#### Frosted-glass surface

Apply this class to any panel, modal, side-sheet, or notification drawer that sits in front of a background (map, dashboard content):

```css
/* src/styles/glass.css */
.glass {
  background: rgba(255, 255, 255, 0.65);
  backdrop-filter: blur(12px) saturate(180%);
  -webkit-backdrop-filter: blur(12px) saturate(180%);
  border: 1px solid rgba(255, 255, 255, 0.3);
  box-shadow: 0 4px 24px 0 rgba(0,0,0,0.08),
              inset 0 1px 0 rgba(255,255,255,0.6);
}
```

Surfaces that must use `.glass`: map overlay panel, quick-actions modal, notification drawer, analytics filter sheet, `ReportDetailPage` side panel.

Background for pages with glass panels: a subtle radial-gradient mesh behind the main content area (`from-blue-50 via-white to-indigo-50`), fixed position.

#### Navigation sidebar

**Before:** a flat list of every page link.
**After:** grouped, labelled, icon-annotated, collapsible.

```
▸ REPORTS              (group label)
  🗂  My Reports         /dashboard         (citizen)
  ➕  New Report          /reports/new       (citizen)
  🗺  Map View            /map               (all)

▸ WORK                 (group label, officer only)
  📋  My Queue            /queue

▸ ADMIN                (group label, admin only)
  👥  Users               /admin/users
  🏢  Departments         /admin/departments
  📊  Analytics           /analytics

▸ SYSTEM               (group label)
  🔔  Notifications       /notifications
```

Rules:
- Group labels are uppercase, 11 px, `text-ink-muted`, non-clickable.
- Each item has a 20×20 icon (Heroicons outline, inline SVG) + label, with `gap-3` between them.
- Active item: `bg-brand-light text-brand font-medium rounded-lg`.
- Hover: `bg-gray-50 rounded-lg`, 150 ms ease.
- Groups a user's role never sees are not rendered at all (not hidden).
- The sidebar is 240 px wide on desktop (`lg:` breakpoint), collapses to a 64 px icon-only rail at `md:`, and to a bottom sheet on mobile (`< md:`).

#### Top navigation bar

The search bar is **removed from the main layout**. In its place: a compact `⌘K` search widget in the top-right of the nav bar.

```
[ Logo + app name ]   ............   [ ⌘K  Search ]  [ 🔔 3 ]  [ avatar ▾ ]
```

The widget is a pill-shaped button: `border border-gray-200 rounded-full px-3 py-1.5 text-sm text-ink-secondary`. It shows the text "Search" and a `⌘K` badge (or `Ctrl K` on Windows, detected at runtime via `navigator.platform`).

Pressing `⌘K` or clicking the widget opens the **Quick Actions modal** (see below).

#### Quick Actions modal (`⌘K`)

A centred modal with `.glass` surface, `max-w-xl w-full`, slides down 8 px and fades in over 150 ms on open.

Structure:
```
┌─────────────────────────────────┐
│ 🔍  [Search reports, actions…]  │  ← autofocused text input
├─────────────────────────────────┤
│ RECENT                          │
│   📄 Report #1234 · InProgress  │
│   📄 Report #1198 · Resolved    │
├─────────────────────────────────┤
│ QUICK ACTIONS                   │
│   ➕ New Report    ⌘N           │
│   🗺 Open Map      ⌘M           │
│   🔔 Notifications ⌘⇧N          │
└─────────────────────────────────┘
```

- Typing filters both sections in real time (client-side, no API call under 300 ms debounce).
- Arrow keys navigate rows; `Enter` activates; `Escape` closes.
- `⌘N` and `⌘M` shortcuts work globally while the modal is open.
- Recent items are the last 5 reports from the in-memory list already loaded for the dashboard (no extra fetch).

#### Primary CTA button

The main submit/confirm button on any form (Submit Report, Assign, Resolve…) uses this component:

```jsx
// src/components/CtaButton.jsx
// default label e.g. "Submit Report", hover label e.g. "Let's go! →"
// icon: a PaperAirplaneIcon (Heroicons)
```

Behaviour:
- **Rest state:** label text + static icon.
- **Hover state:** label text swaps to the `hoverLabel` prop (e.g. "Send it! →"); the icon plays a looping CSS animation where the plane flies off to the top-right, re-enters from the bottom-left, and repeats every 1.2 s.

```css
@keyframes fly-loop {
  0%   { transform: translate(0, 0)     rotate(-45deg); opacity: 1; }
  45%  { transform: translate(14px,-14px) rotate(-45deg); opacity: 0; }
  46%  { transform: translate(-14px,14px) rotate(-45deg); opacity: 0; }
  100% { transform: translate(0, 0)     rotate(-45deg); opacity: 1; }
}
.cta-icon-fly { animation: fly-loop 1.2s ease-in-out infinite; }
```

The hover label and animation are only applied when the cursor is over the button (`:hover` class added via `onMouseEnter`/`onMouseLeave`).

Per-form hover labels:

| Form / page | Rest label | Hover label |
|---|---|---|
| New Report submit | Submit Report | Send it! |
| Login | Sign in | Let's go! |
| Register | Create account | Welcome aboard! |
| Assign report | Assign | Done! |
| Resolve report | Mark Resolved | Close it out! |

#### Information hierarchy and accordions

Fold low-priority content behind `<details>`/`<summary>` accordions (or a Headless UI `Disclosure`) with a 200 ms height transition. Use the accordion pattern for:

- **Report Detail page:** "Raw coordinates", "Internal IDs", "Event timeline" (the status history table is the primary content, stays open by default; the other two are collapsed by default).
- **Admin Assign page:** "Officer details" (name, email, department — collapsed by default; the department selector and officer dropdown are the primary content).
- **Analytics page:** filter controls are inside a collapsible "Filters" accordion, expanded by default on desktop, collapsed by default on mobile.

Order of operations rule — render sections top-to-bottom in the order a user acts, not in database column order:
1. The action the user came to perform (form or primary data).
2. Context that informs that action (status badge, timeline summary).
3. Supporting detail (coordinates, IDs, full history) — in accordions.

#### Status badges

Consistent pill badges everywhere a report status appears:

```jsx
// src/components/StatusBadge.jsx
// renders: <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium ...">
//   <span className="w-1.5 h-1.5 rounded-full" />   ← coloured dot
//   {statusLabel(status)}
// </span>
```

Colours come from the `status` design tokens. The dot pulses with a subtle `animate-pulse` on `Submitted` and `Assigned` statuses to signal "active".

#### Cards and panels

All content cards (report list items, queue rows, analytics summary cards):
- `bg-surface-frosted glass rounded-2xl px-5 py-4 shadow-card`
- Hover: `shadow-panel transition-shadow duration-150`
- No hard borders on frosted cards; the glass border handles separation.

Modals and drawers: `.glass rounded-2xl shadow-panel`; animate with `transition-all duration-150 ease-out` entering (opacity 0→1, translateY 8→0).

#### Responsive breakpoints

| Breakpoint | Sidebar | Nav bar | Cards |
|---|---|---|---|
| `< 640px` (mobile) | bottom sheet, icons only | full-width, logo + bell + avatar | single column |
| `640–1024px` (tablet) | 64 px icon rail | logo + ⌘K widget + bell | two columns |
| `> 1024px` (desktop) | 240 px full labels | full top bar | three columns on analytics |

---

## Data Models

### auth-service (`auth_db`)

```sql
CREATE TABLE users (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name     TEXT NOT NULL,
  email         TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('citizen','officer','admin')),
  department_id UUID,
  is_active     BOOLEAN NOT NULL DEFAULT TRUE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

### issue-service (`issue_db`)

```sql
CREATE TABLE categories (
  id   SERIAL PRIMARY KEY,
  name TEXT UNIQUE NOT NULL
);
-- Seed: Road Damage, Water Interruption, Waste Collection, Streetlight, Drainage, Other

CREATE TABLE reports (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  citizen_id    UUID NOT NULL,
  title         TEXT NOT NULL,
  description   TEXT NOT NULL,
  category_id   INTEGER REFERENCES categories(id),
  latitude      NUMERIC(9,6) NOT NULL,
  longitude     NUMERIC(9,6) NOT NULL,
  address_text  TEXT,
  photo_path    TEXT,
  status        TEXT NOT NULL DEFAULT 'Submitted'
                CHECK (status IN ('Submitted','Assigned','InProgress','Resolved','Rejected')),
  department_id UUID,
  officer_id    UUID,
  status_event_at     TIMESTAMPTZ,  -- occurredAt of last report.status_changed consumed
  assignment_event_at TIMESTAMPTZ,  -- occurredAt of last report.assigned consumed
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX ON reports(citizen_id);
CREATE INDEX ON reports(status);
CREATE INDEX ON reports(department_id);

CREATE TABLE processed_events (
  event_id     TEXT PRIMARY KEY,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

### geo-service (`geo_db`, PostGIS)

```sql
CREATE TABLE report_locations (
  report_id      UUID PRIMARY KEY,
  geom           GEOGRAPHY(Point,4326),  -- nullable: may be created by status_changed before submitted
  address_text   TEXT,
  category       TEXT,                   -- nullable: filled when report.submitted is processed
  status         TEXT NOT NULL DEFAULT 'Submitted',
  status_event_at TIMESTAMPTZ,           -- occurredAt of the last report.status_changed that set status
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- Note: CREATE EXTENSION IF NOT EXISTS postgis; must run in geo_db before this DDL.
CREATE INDEX ON report_locations USING GIST(geom);

CREATE TABLE geocode_cache (
  key        TEXT PRIMARY KEY,
  response   JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE processed_events (
  event_id     TEXT PRIMARY KEY,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

### workflow-service (`workflow_db`)

```sql
CREATE TABLE departments (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name        TEXT UNIQUE NOT NULL,
  description TEXT
);
-- Seed: Roads, Water, Sanitation, Electricity, Drainage

CREATE TABLE assignments (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id     UUID NOT NULL,
  department_id UUID NOT NULL,
  officer_id    UUID,
  assigned_by   UUID NOT NULL,
  assigned_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  is_current    BOOLEAN NOT NULL DEFAULT TRUE
);
CREATE INDEX ON assignments(report_id, is_current);

CREATE TABLE status_history (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id   UUID NOT NULL,
  from_status TEXT NOT NULL,
  to_status   TEXT NOT NULL,
  changed_by  UUID NOT NULL,
  note        TEXT,
  changed_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE report_cache (
  report_id     UUID PRIMARY KEY,
  citizen_id    UUID NOT NULL,
  category      TEXT NOT NULL,
  department_id UUID,
  status        TEXT NOT NULL DEFAULT 'Submitted'
);

CREATE TABLE officers (
  user_id       UUID PRIMARY KEY,
  department_id UUID,
  is_active     BOOLEAN NOT NULL DEFAULT TRUE,
  event_at      TIMESTAMPTZ,              -- occurredAt of the event that last updated this row
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- Populated from user.registered (role=officer) and user.updated events.
-- Used for: validating officerId on assignment (Req 12.1), queue filtering
-- (Req 14.1 / GET /workflow/queue), and department permission checks (Req 13.3).
-- Assigning to an inactive officer or one outside the target department returns 422 (Req 15.3).

CREATE TABLE processed_events (
  event_id     TEXT PRIMARY KEY,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

### notification-service (`notification_db`)

```sql
CREATE TABLE user_contacts (
  user_id       UUID PRIMARY KEY,
  email         TEXT NOT NULL,
  full_name     TEXT,
  role          TEXT NOT NULL,
  department_id UUID,
  is_active     BOOLEAN NOT NULL DEFAULT TRUE
);
-- is_active is updated from user.updated events.
-- Inactive users are excluded from department fan-out when sending notifications.

CREATE TABLE notifications (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_user_id UUID NOT NULL,
  type              TEXT NOT NULL,
  title             TEXT NOT NULL,
  body              TEXT NOT NULL,
  report_id         UUID,
  event_id          TEXT,                -- envelope eventId that triggered this row
  is_read           BOOLEAN NOT NULL DEFAULT FALSE,
  email_status      TEXT NOT NULL DEFAULT 'pending'
                    CHECK (email_status IN ('pending','sent','failed')),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX ON notifications(recipient_user_id);
-- One row per (event, recipient): enforced by UNIQUE constraint on event_id + recipient.
-- The old (recipient_user_id, type, report_id, created_at::date) index was invalid.
CREATE UNIQUE INDEX ON notifications(event_id, recipient_user_id) WHERE event_id IS NOT NULL;

CREATE TABLE processed_events (
  event_id     TEXT PRIMARY KEY,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

### analytics-service (`analytics_db`)

```sql
CREATE TABLE report_facts (
  report_id         UUID PRIMARY KEY,
  category          TEXT,              -- nullable: may arrive via status_changed before submitted
  department_id     UUID,
  department_name   TEXT,
  status            TEXT NOT NULL DEFAULT 'Submitted',
  created_at        TIMESTAMPTZ,       -- nullable: set when report.submitted is processed
  assigned_at       TIMESTAMPTZ,
  resolved_at       TIMESTAMPTZ,
  latitude          NUMERIC(9,6),      -- nullable: set when report.submitted is processed
  longitude         NUMERIC(9,6),      -- nullable: set when report.submitted is processed
  -- Per-field event timestamps for conflict resolution (Req 18.2).
  -- Prevents a late-arriving event from overwriting a field set by a more-recent event.
  submitted_event_at  TIMESTAMPTZ,     -- occurredAt of the report.submitted event
  status_event_at     TIMESTAMPTZ,     -- occurredAt of the last report.status_changed event
  assignment_event_at TIMESTAMPTZ      -- occurredAt of the last report.assigned event
);
CREATE INDEX ON report_facts(department_id);
CREATE INDEX ON report_facts(status);
CREATE INDEX ON report_facts(created_at);

CREATE TABLE processed_events (
  event_id     TEXT PRIMARY KEY,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

### Idempotency table (all services)

Every backend service that consumes events SHALL maintain a `processed_events(event_id TEXT PRIMARY KEY, processed_at TIMESTAMPTZ)` table in its own database. This includes issue-service, geo-service, and workflow-service, not only notification-service and analytics-service. The consumer checks for the `eventId` and writes the side-effect in a single transaction; duplicate events are acknowledged and skipped.

Add the following `processed_events` DDL to the data models for issue-service, geo-service, and workflow-service (it is already present in notification-service and analytics-service):

```sql
CREATE TABLE processed_events (
  event_id     TEXT PRIMARY KEY,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

---

## Event Contracts

### Exchange Configuration

```
Exchange name : civiclink.events
Type          : topic
Durability    : durable
```

Each consumer creates a durable queue named `<service>.<routing-key>` with a dead-letter exchange routing undeliverable messages to `<service>.dlq`.

### Event Envelope (all events)

```json
{
  "eventId":    "uuid-v4",
  "eventType":  "report.status_changed",
  "version":    1,
  "occurredAt": "2024-01-15T10:30:00.000Z",
  "producer":   "workflow-service",
  "data":       {}
}
```

Schema file: `libs/event-contracts/schemas/envelope.v1.json`

### Event Payloads

#### `user.registered` (producer: auth-service)

```json
{
  "userId":       "uuid",
  "email":        "string",
  "fullName":     "string",
  "role":         "citizen|officer|admin",
  "departmentId": "uuid|null"
}
```

Consumers: notification-service

#### `user.updated` (producer: auth-service)

```json
{
  "userId":       "uuid",
  "email":        "string",
  "fullName":     "string",
  "role":         "citizen|officer|admin",
  "departmentId": "uuid|null",
  "isActive":     "boolean"
}
```

Consumers: notification-service, workflow-service

#### `report.submitted` (producer: issue-service)

```json
{
  "reportId":    "uuid",
  "citizenId":   "uuid",
  "category":    "string",
  "title":       "string",
  "latitude":    "number",
  "longitude":   "number",
  "addressText": "string|null",
  "createdAt":   "ISO-8601"
}
```

`addressText` is populated from the value returned by `GET /geo/reverse` during report creation. It may be null if the reverse-geocode call fails. It is stored in `reports.address_text` (issue-service) and forwarded in the event so that geo-service and notification-service can use it without a separate lookup.

Consumers: workflow-service, notification-service, analytics-service, geo-service

#### `report.assigned` (producer: workflow-service)

```json
{
  "reportId":       "uuid",
  "citizenId":      "uuid",
  "departmentId":   "uuid",
  "departmentName": "string",
  "officerId":      "uuid|null",
  "assignedBy":     "uuid"
}
```

Consumers: notification-service, analytics-service

#### `report.status_changed` (producer: workflow-service)

```json
{
  "reportId":      "uuid",
  "citizenId":     "uuid",
  "fromStatus":    "string",
  "toStatus":      "string",
  "changedBy":     "uuid",
  "note":          "string|null",
  "viaAssignment": "boolean"
}
```

`viaAssignment` is `true` when the assign endpoint emitted this event (auto-transition on assignment), and `false` for all officer- or admin-initiated transitions via the status endpoint. Notification_Service uses this flag to suppress the duplicate citizen notification when `viaAssignment = true` (S3).

### libs/event-contracts API

```js
// enqueue: validates payload, mints a stable eventId once, inserts one outbox row in the caller's transaction
await eventContracts.enqueue(client, 'report.submitted', data);

// startRelay: background loop — reads unsent outbox rows ordered by bigserial id, publishes with confirms, sets sent_at
eventContracts.startRelay({ pool, connection, serviceName });

// consume: asserts topology idempotently, validates envelope, calls handler;
//          on failure republishes with x-retry incremented (1s/2s/4s); after 3rd failure routes to <service>.dlq
await eventContracts.consume({ connection, service: 'workflow', routingKey: 'report.submitted', handler });

// processOnce: check processed_events + run fn in one transaction; returns 'processed' or 'duplicate'
await eventContracts.processOnce(pool, envelope, async (client) => { /* side effects using client */ });
```

---

## Repository Structure

```
civic-link/
  docker-compose.yml
  .env.example
  README.md
  package.json                    # npm workspaces root
  .eslintrc.js
  .prettierrc

  libs/
    auth-middleware/
      src/index.js                # requireAuth(roles[]) middleware factory; pins algorithms: ['RS256']
      package.json
    event-contracts/
      schemas/
        envelope.v1.json
        user.registered.v1.json
        user.updated.v1.json
        report.submitted.v1.json
        report.assigned.v1.json
        report.status_changed.v1.json  # includes viaAssignment: boolean
      src/
        index.js                  # enqueue(), startRelay(), consume(), processOnce(), OUTBOX_DDL, TOPOLOGY
        topology.js               # generates rabbitmq/definitions.json (run via npm script)
      package.json
    service-kit/
      src/
        logger.js                 # pino JSON logger
        correlationId.js          # middleware: read/generate X-Correlation-ID
        errorHandler.js           # 400/422/500 error format
        healthRouter.js           # GET /health → { status: 'ok' }
        httpClient.js             # axios wrapper forwarding correlation ID and Authorization
        migrations.js             # runMigrations(pool, dir)
        backoff.js                # connectWithBackoff(fn)
        index.js
      test-utils/
        startPostgres.js          # Testcontainers helper
      package.json

  services/
    auth-service/
      src/
        routes/           auth.js, users.js, jwks.js
        controllers/      auth.controller.js, users.controller.js
        services/         auth.service.js, users.service.js
        repositories/     users.repository.js
        events/           publishers/user.registered.js
        config/           index.js
        app.js
        server.js
      tests/
        unit/
        api/
      openapi.yaml
      Dockerfile
      package.json

    issue-service/        (same layout)
    geo-service/          (same layout)
    workflow-service/     (same layout)
    notification-service/ (same layout + templates/)
    analytics-service/    (same layout)

  gateway/
    nginx.conf

  web-frontend/
    src/
      components/
      pages/
      context/
      hooks/
      services/           api.js (Axios instance)
    public/
    index.html
    vite.config.js
    Dockerfile
    package.json

  docs/
    SRS.md
    REUSE.md
    DECISIONS.md
    diagrams/
      component-diagram.puml
      deployment-diagram.puml
      sequence-status-change.puml

  tests/
    e2e/
      primary-scenario.test.js
      resilience.test.js
```

---

## Docker Compose Setup

### Services and Health Checks

```yaml
services:
  postgres:
    image: postgis/postgis:16-3.4-alpine
    environment:
      POSTGRES_USER: ${POSTGRES_USER}
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD}
    volumes:
      - pgdata:/var/lib/postgresql/data
      - ./db-init:/docker-entrypoint-initdb.d
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U ${POSTGRES_USER}"]
      interval: 5s
      retries: 10

  rabbitmq:
    image: rabbitmq:3-management-alpine
    healthcheck:
      test: ["CMD", "rabbitmq-diagnostics", "ping"]
      interval: 10s
      retries: 10

  mailpit:
    image: axllent/mailpit

  auth-service:
    build:
      context: .
      dockerfile: services/auth-service/Dockerfile
    environment:
      AUTH_DATABASE_URL: ${AUTH_DATABASE_URL}
      AUTH_PORT: ${AUTH_PORT}
      RABBITMQ_URL: ${RABBITMQ_URL}
      JWT_PRIVATE_KEY_PATH: ${JWT_PRIVATE_KEY_PATH}
      JWT_PUBLIC_KEY_PATH: ${JWT_PUBLIC_KEY_PATH}
      AUTH_JWKS_URL: ${AUTH_JWKS_URL}
      ADMIN_EMAIL: ${ADMIN_EMAIL}
      ADMIN_PASSWORD: ${ADMIN_PASSWORD}
    depends_on:
      postgres: { condition: service_healthy }
      rabbitmq: { condition: service_healthy }
    healthcheck:
      test: ["CMD-SHELL", "wget -qO- http://localhost:3001/health || exit 1"]
      interval: 10s
      retries: 5
    volumes:
      - jwt-keys:/app/keys

  # Each backend service uses the same pattern:
  # - build: { context: ., dockerfile: services/<name>/Dockerfile }   (root context so libs/ is visible)
  # - environment: only the variables that service needs (no env_file: .env)
  # - depends_on healthy postgres and rabbitmq
  # - healthcheck: wget -qO- http://localhost:<PORT>/health || exit 1
  # Ports 3002–3006 for issue, geo, workflow, notification, analytics respectively.

  api-gateway:
    image: nginx:alpine
    volumes:
      - ./gateway/nginx.conf:/etc/nginx/nginx.conf:ro
    ports:
      - "8080:80"
    depends_on:
      auth-service: { condition: service_healthy }
      # ... all backend services

  web-frontend:
    build:
      context: ./web-frontend
      args:
        VITE_API_BASE_URL: http://localhost:8080
    ports:
      - "3000:8080"
    # VITE_API_BASE_URL must be a build arg, not a runtime environment variable.
    # Vite bakes VITE_* values into the bundle at build time.
    # The ARG is declared in the Dockerfile before `RUN vite build`.
    # The frontend is served by nginxinc/nginx-unprivileged on port 8080.

volumes:
  pgdata:
  issue-photos:
  jwt-keys:        # mounted to auth-service:/app/keys; chown to non-root user in Dockerfile
```

**DB init script** (`db-init/init.sh`, executable shell script) creates six databases owned by their service roles, enables PostGIS in `geo_db`, and revokes public access. Passwords are read from environment variables at runtime so they never appear hardcoded in a static file:

```bash
#!/bin/sh
set -e
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" <<-EOSQL
  CREATE ROLE auth_svc      LOGIN PASSWORD '$AUTH_DB_PASSWORD';
  CREATE ROLE issue_svc     LOGIN PASSWORD '$ISSUE_DB_PASSWORD';
  CREATE ROLE geo_svc       LOGIN PASSWORD '$GEO_DB_PASSWORD';
  CREATE ROLE workflow_svc  LOGIN PASSWORD '$WORKFLOW_DB_PASSWORD';
  CREATE ROLE notif_svc     LOGIN PASSWORD '$NOTIF_DB_PASSWORD';
  CREATE ROLE analytics_svc LOGIN PASSWORD '$ANALYTICS_DB_PASSWORD';

  CREATE DATABASE auth_db         OWNER auth_svc;
  CREATE DATABASE issue_db        OWNER issue_svc;
  CREATE DATABASE geo_db          OWNER geo_svc;
  CREATE DATABASE workflow_db     OWNER workflow_svc;
  CREATE DATABASE notification_db OWNER notif_svc;
  CREATE DATABASE analytics_db    OWNER analytics_svc;

  REVOKE CONNECT ON DATABASE auth_db         FROM PUBLIC;
  REVOKE CONNECT ON DATABASE issue_db        FROM PUBLIC;
  REVOKE CONNECT ON DATABASE geo_db          FROM PUBLIC;
  REVOKE CONNECT ON DATABASE workflow_db     FROM PUBLIC;
  REVOKE CONNECT ON DATABASE notification_db FROM PUBLIC;
  REVOKE CONNECT ON DATABASE analytics_db    FROM PUBLIC;
EOSQL

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname geo_db <<-EOSQL
  CREATE EXTENSION IF NOT EXISTS postgis;
EOSQL
```

Each service's `DATABASE_URL` in `.env.example` MUST use its own role, not the superuser. Categories and departments are seeded by each service on startup via `runMigrations`.

### Environment Variables (`.env.example`)

```
POSTGRES_USER=civiclink
POSTGRES_PASSWORD=secret

# Per-service database URLs (each service uses its own role, not the superuser)
AUTH_DATABASE_URL=postgres://auth_svc:auth_secret@postgres:5432/auth_db
ISSUE_DATABASE_URL=postgres://issue_svc:issue_secret@postgres:5432/issue_db
GEO_DATABASE_URL=postgres://geo_svc:geo_secret@postgres:5432/geo_db
WORKFLOW_DATABASE_URL=postgres://workflow_svc:workflow_secret@postgres:5432/workflow_db
NOTIFICATION_DATABASE_URL=postgres://notif_svc:notif_secret@postgres:5432/notification_db
ANALYTICS_DATABASE_URL=postgres://analytics_svc:analytics_secret@postgres:5432/analytics_db

# Each service reads its own DATABASE_URL variable (e.g. AUTH_DATABASE_URL in auth-service).
# Do not share one DATABASE_URL across all services.

# Per-service PORT variables
AUTH_PORT=3001
ISSUE_PORT=3002
GEO_PORT=3003
WORKFLOW_PORT=3004
NOTIFICATION_PORT=3005
ANALYTICS_PORT=3006

RABBITMQ_URL=amqp://guest:guest@rabbitmq:5672

AUTH_JWKS_URL=http://auth-service:3001/.well-known/jwks.json
JWT_PRIVATE_KEY_PATH=/app/keys/private.pem
JWT_PUBLIC_KEY_PATH=/app/keys/public.pem

ADMIN_EMAIL=admin@civiclink.local
ADMIN_PASSWORD=Admin1234!

GEO_SERVICE_URL=http://geo-service:3003
ISSUE_SERVICE_URL=http://issue-service:3002

SMTP_HOST=mailpit
SMTP_PORT=1025
MAIL_FROM=no-reply@civiclink.local

SERVICE_AREA_BBOX=-180,-90,180,90

NOMINATIM_BASE_URL=https://nominatim.openstreetmap.org
NOMINATIM_USER_AGENT=CivicLink/1.0 (course project)

VITE_API_BASE_URL=http://localhost:8080
# Note: VITE_API_BASE_URL is a Vite build arg. Pass it via docker-compose build args:,
# not as a runtime environment: entry. See web-frontend Dockerfile ARG declaration.

# JWT key volume: mount a named volume to /app/keys in auth-service.
# The directory must be writable by the non-root user (chown in Dockerfile).
JWT_PRIVATE_KEY_PATH=/app/keys/private.pem
JWT_PUBLIC_KEY_PATH=/app/keys/public.pem
```

---

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: Status transition validity

*For any* report in any valid status and any attempted transition, the workflow service shall permit the transition if and only if it appears in the allowed transition table, and reject it otherwise.

**Validates: Requirements 13.1, 13.2**

### Property 2: Status history completeness

*For any* sequence of valid status transitions applied to a report, the status_history table shall contain exactly one record per transition, preserving the full audit trail with no gaps or duplicates.

**Validates: Requirements 13.6**

### Property 3: Coordinate validation correctness

*For any* latitude/longitude pair, the geo-service validate endpoint shall return `valid: true` if and only if the latitude is in \[-90, 90\], the longitude is in \[-180, 180\], and both values fall within the configured SERVICE_AREA_BBOX.

**Validates: Requirements 8.1, 8.2, 8.3**

### Property 4: Event idempotency

*For any* event delivered one or more times to a consumer, the resulting database state shall be identical to processing that event exactly once.

**Validates: Requirements 25.2**

### Property 5: Report submission requires valid coordinates

*For any* report creation attempt, the issue-service shall reject the request (HTTP 422) if and only if the geo-service returns `valid: false` for the supplied coordinates.

**Validates: Requirements 5.4, 5.5**

### Property 6: Role-scoped report visibility

*For any* authenticated user, the reports list endpoint shall return only the reports that user's role permits: citizen sees only own reports, officer sees only department reports, admin sees all reports.

**Validates: Requirements 6.1, 6.2, 6.3**

### Property 7: Notification creation per event

*For any* consumed event of type `report.submitted`, `report.assigned`, `report.status_changed` (with `viaAssignment = false`), or `user.registered`, the notification-service shall create at least one notification record for each intended recipient defined in requirements 16.1–16.5.

**Validates: Requirements 16.1, 16.2, 16.3, 16.4, 16.5**

### Property 8: Analytics facts populated from events only

*For any* report whose lifecycle events have all been consumed, the `report_facts` row shall reflect the latest status and all timestamps set by the event sequence, with no data sourced from direct database reads of other services.

**Validates: Requirements 18.1, 18.2**

### Property 9: Reverse geocoding cache hit consistency

*For any* coordinate pair that has been successfully reverse-geocoded and cached, subsequent requests for the same coordinate pair shall return the same address string from the cache without calling the Nominatim API.

**Validates: Requirements 10.2**

### Property 10: Marker data currency

*For any* report whose `report.status_changed` event has been consumed by Geo_Service, the `report_locations` row for that report shall reflect the latest status value from the event.

**Validates: Requirements 9.4**

### Property 11: User contact data currency

*For any* user whose `user.updated` event has been consumed by Notification_Service, the `user_contacts` row shall reflect the updated email, role, departmentId, and isActive from the event.

**Validates: Requirements 16.6**

### Property 12: Issue-service department sync

*For any* report that has received a `report.assigned` event consumed by Issue_Service, the report's local `department_id` and `officer_id` fields shall match the values in that event.

**Validates: Requirements 7.2**

---

## Error Handling

### Shared Error Response Format

All services return errors in this JSON structure:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Human-readable description"
  }
}
```

### Common HTTP Status Codes

| Status | Usage |
|---|---|
| 400 | Malformed request body or query params (unparseable JSON, wrong Content-Type) |
| 401 | Missing or expired JWT |
| 403 | Valid JWT but insufficient role |
| 404 | Resource not found; also returned instead of 403 when a non-owner requests `GET /reports/:id` (avoids leaking existence — see Req 17.4) |
| 409 | Conflict (duplicate email, invalid state transition, assigning a resolved report) |
| 422 | Semantically invalid input (bad coordinates, missing required note, validation failures) |
| 500 | Unhandled server error; logged with correlation ID |
| 503 | Upstream dependency unreachable (Geo_Service down on report submit, Issue_Service down on assign) |

### RabbitMQ Error Handling

- Each service's consumer is wrapped in a try/catch. On caught error, the message is nack'd.
- Retry count is tracked via message headers. After 3 attempts, the message is forwarded to `<service>.dlq` via the dead-letter exchange. Messages that fail envelope schema validation are sent directly to the DLQ without retrying.
- Services reconnect to RabbitMQ on startup using exponential backoff: 1 s, 2 s, 4 s, 8 s, capped at 30 s.

### Transactional Outbox

To prevent event loss on crashes between DB commit and publish, each service that publishes events SHALL use a transactional outbox pattern. This is the authoritative approach; Req 25.6 is updated to align with it (the "publish first, fall back to outbox" wording in earlier drafts was incorrect and has been removed).

1. In the same DB transaction as the business write, insert the pending event payload into a local `outbox(id, routing_key, payload, created_at, sent_at)` table.
2. A background process (or in-process loop) reads unsent outbox rows, publishes them with RabbitMQ publisher confirms, and marks them `sent_at = NOW()` on success.
3. If the publish fails after retries, the row stays unsent and is retried on the next loop iteration.

This ensures at-least-once delivery without a distributed transaction.

### Correlation IDs

Each incoming HTTP request is assigned a `X-Correlation-ID` header (generated if absent). This ID is logged in every JSON log line and forwarded in outbound service-to-service requests.

---

## Testing Strategy

PBT is applicable for the core business logic layers (state machine, coordinate validation, event idempotency). Infrastructure interactions (RabbitMQ wiring, Postgres connectivity, SMTP delivery) use integration tests with 1–3 representative examples.

**Property-based testing library:** `fast-check` (Node.js)

**Unit tests:** Jest, targeting `src/services/` at 70% line coverage. Focus on the state machine, permission checks, filter building, and event handlers.

**API tests:** Supertest against the exported Express `app.js`. Every endpoint tested for success, validation failure, 401, and 403 paths.

**Contract tests:** `jest-openapi` validates responses against `openapi.yaml`. Event payloads validated against JSON Schemas in `libs/event-contracts`.

**Integration tests:** Testcontainers (or the Compose test profile) used for the workflow → notification cross-service test (TST-04).

**End-to-end tests:** `tests/e2e/primary-scenario.test.js` executes the inline seven-step acceptance scenario from Req 27.5 through the gateway. `tests/e2e/resilience.test.js` covers TST-06 (notification-service down, submit report, restart, verify notification appears). Emails are verified via the Mailpit HTTP API (`http://localhost:8025/api/v1`). Coverage threshold enforced at 70% lines via `coverageThreshold` in each service's Jest config.

**Property test tag format:** `Feature: civic-link, Property {N}: {property_text}`

Each property-based test runs a minimum of 100 iterations via `fast-check`'s `fc.assert(fc.property(...))`.
