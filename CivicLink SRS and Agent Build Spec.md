# CivicLink: Software Requirements Specification and Agent Build Spec

**Project:** A Component-Based Citizen Issue Reporting and Public Service Management System\
**Course:** Software Component Design (Section B)\
**Version:** 1.0, 26 November 2026\
**Team:** Halid Mohamed (0616/15), Ekram Tofik (0421/15), Fikir Mekonen (0552/15), Firaol Tsegaye (0561/15), Ekram Jemal (0420/15), Eyuel Gebreslasie (0510/15)

---

## 0. How an AI Agent Must Use This Document

This document is both an SRS and a build instruction set. Follow these rules throughout:

1. **Build in the order of Section 14.** Do not start a phase before the previous phase's acceptance checks pass.
2. **Every requirement has an ID** (e.g. `FR-ISS-03`). Reference the ID in code comments, test names and commit messages.
3. **Reuse before you write.** Section 4 lists existing software that must be used. Do not re-implement authentication primitives, map rendering, message brokering, PDF or Excel generation.
4. **Components are microservices.** Each service is independently built, tested, containerised and deployed. A service may only talk to another service through its documented REST API or through RabbitMQ events. It must never read another service's database or import another service's internal code.
5. **Contracts come first.** Before writing a service's logic, write its `openapi.yaml` and its event schemas. Code must match the contract, and contract tests must prove it.
6. **Do not add features outside this document.** If something is ambiguous, choose the simplest option, record it in `docs/DECISIONS.md`, and continue.
7. **Definition of done for each service:** OpenAPI file present, unit tests passing, at least one integration test passing, Dockerfile builds, health endpoint answers, service runs under Docker Compose.

---

## 1. Introduction

### 1.1 Purpose

This SRS defines the functional and non-functional requirements of CivicLink, a web platform that connects citizens with public service departments, and prescribes the component (microservice) architecture used to build it.

### 1.2 Scope

CivicLink lets citizens report local problems (damaged roads, water interruptions, uncollected waste, broken streetlights, blocked drainage) with a description, category, optional photo and a map location. Administrators assign reports to departments or officers. Officers progress and resolve reports. Citizens track progress and receive notifications. Administrators and officers view filtered summaries and export PDF or Excel reports.

### 1.3 Definitions

| Term | Meaning |
| --- | --- |
| Report | A citizen-submitted issue |
| Department | A public service unit (e.g. Roads, Water, Sanitation) |
| Officer | A user belonging to a department who processes reports |
| Provided interface | An API or event a component offers to others |
| Required interface | An API or event a component needs from others |
| Event | An asynchronous message published to RabbitMQ |

### 1.4 Course Requirements This Project Must Demonstrate

At least five components, provided and required interfaces, reuse of existing software, component composition, integration, testing, and independent container-based deployment. Section 15 maps each to evidence.

---

## 2. Overall Description

### 2.1 Users and Roles

| Role | Capabilities |
| --- | --- |
| **Citizen** | Register, log in, create reports, view and track own reports, view notifications |
| **Officer** | View reports assigned to them or their department, update status, add resolution notes, view notifications |
| **Administrator** | Manage users and departments, assign reports, view all reports, view analytics and export |

### 2.2 Permission Matrix

| Action | Citizen | Officer | Admin |
| --- | --- | --- | --- |
| Register / login | yes | yes | yes |
| Create report | yes | no | yes |
| View own reports | yes | yes (assigned) | all |
| View all reports | no | department only | yes |
| Assign report | no | no | yes |
| Change report status | no | assigned only | yes |
| Manage users / departments | no | no | yes |
| View analytics / export | no | own department | yes |
| View own notifications | yes | yes | yes |

### 2.3 Constraints

- Backend: Node.js 20 with Express.js. Frontend: React. Database: PostgreSQL. Messaging: RabbitMQ. Maps: Leaflet with OpenStreetMap tiles.
- Everything runs with a single `docker compose up`.
- Tests use Jest and Supertest.

### 2.4 Assumptions

- One Postgres server hosts a separate database per service (logical isolation).
- Email is delivered to a development SMTP catcher (Mailpit) in the course demo.
- Photos are stored on a Docker volume owned by the issue service.

---

## 3. System Architecture

### 3.1 Style

Loosely coupled microservices with **additive composition** and **event-driven interaction**. Synchronous calls use REST through an API gateway. Asynchronous cross-component communication uses RabbitMQ topic events.

### 3.2 Component Overview

| # | Component | Type | Port | Responsibility |
| --- | --- | --- | --- | --- |
| C1 | `api-gateway` | Reused (Traefik or Nginx) | 8080 | Single entry point, routing, CORS |
| C2 | `auth-service` | Custom | 3001 | Users, roles, login, JWT issuing, JWKS |
| C3 | `issue-service` | Custom | 3002 | Report CRUD, categories, photo upload |
| C4 | `geo-service` | Custom | 3003 | Coordinate validation, spatial queries, reverse geocoding |
| C5 | `workflow-service` | Custom | 3004 | Departments, assignments, status state machine |
| C6 | `notification-service` | Custom | 3005 | Consumes events, sends email, stores in-app notifications |
| C7 | `analytics-service` | Custom | 3006 | Event-fed read model, filtered summaries, PDF and Excel export |
| C8 | `web-frontend` | Custom (React) | 3000 | UI for all roles, Leaflet map |
| C9 | `rabbitmq` | Reused | 5672 / 15672 | Event broker |
| C10 | `postgres` | Reused (PostGIS image) | 5432 | Per-service databases |
| C11 | `mailpit` | Reused | 1025 / 8025 | Dev SMTP and mail viewer |

Shared internal libraries (published as local npm workspaces, treated as reusable components):

- `libs/auth-middleware`: verifies JWTs via the auth-service JWKS and enforces role checks.
- `libs/event-contracts`: JSON Schemas and TypeScript or JSDoc types for every event, plus a publish and consume helper over `amqplib`.

### 3.3 Interaction Diagram (logical)

```mermaid
flowchart LR
  FE[web-frontend] --> GW[api-gateway]
  GW --> AUTH[auth-service]
  GW --> ISS[issue-service]
  GW --> GEO[geo-service]
  GW --> WF[workflow-service]
  GW --> NOT[notification-service]
  GW --> AN[analytics-service]
  ISS -- REST validate location --> GEO
  WF -- REST get report --> ISS
  ISS -- publishes report.submitted --> MQ[(RabbitMQ)]
  WF -- publishes report.assigned, report.status_changed --> MQ
  AUTH -- publishes user.registered --> MQ
  MQ --> NOT
  MQ --> AN
  MQ --> WF
  MQ --> ISS
```

### 3.4 Provided and Required Interfaces

| Component | Provides | Requires |
| --- | --- | --- |
| auth-service | REST `IAuth` (register, login, users, JWKS); event `user.registered` | none |
| issue-service | REST `IReports`; event `report.submitted`; consumes `report.status_changed` to sync status | `IGeo.validate` (REST), JWKS from auth |
| geo-service | REST `IGeo` (validate, nearby, reverse) | Nominatim public API (reused, optional, cached) |
| workflow-service | REST `IWorkflow` (departments, assign, status); events `report.assigned`, `report.status_changed`; consumes `report.submitted` | `IReports.get` (REST), JWKS from auth |
| notification-service | REST `INotifications` (list, mark read); no events published | Consumes `report.submitted`, `report.assigned`, `report.status_changed`, `user.registered`; SMTP |
| analytics-service | REST `IAnalytics` (summary, list, export) | Consumes all report events; JWKS from auth |
| web-frontend | UI | All REST interfaces via gateway |

---

## 4. Reused Existing Components (Mandatory)

Document each reused item's purpose and integration interface in `docs/REUSE.md`.

| Reused component | Used by | Purpose | Integration interface |
| --- | --- | --- | --- |
| Leaflet + react-leaflet | web-frontend | Interactive map, marker picker | JS API |
| OpenStreetMap tiles | web-frontend | Map data | Tile URL |
| Nominatim | geo-service | Reverse geocoding (cached, rate-limited to 1 req/s) | HTTP API |
| RabbitMQ | all backend | Event broker | AMQP via `amqplib` |
| PostgreSQL + PostGIS | all backend | Persistence, spatial queries in geo-service | SQL via `pg` or Prisma |
| Traefik or Nginx | gateway | Routing | Config file |
| `bcrypt` | auth-service | Password hashing | Library |
| `jsonwebtoken` + `jwks-rsa` | auth, libs/auth-middleware | RS256 signing and verification | Library |
| `zod` or `joi` | all services | Input validation | Library |
| `multer` + `sharp` | issue-service | Upload handling, thumbnail | Library |
| `nodemailer` | notification-service | Email sending | Library |
| `pdfkit` | analytics-service | PDF generation | Library |
| `exceljs` | analytics-service | Excel generation | Library |
| `swagger-ui-express` + `swagger-jsdoc` or static YAML | all services | API docs | Library |
| Mailpit | dev | SMTP catcher | SMTP |
| Jest, Supertest, `jest-openapi` | all | Testing and contract checks | Library |

---

## 5. Data Model (per service, own database)

### 5.1 auth-service (`auth_db`)

- `users(id uuid pk, full_name, email unique, password_hash, role enum[citizen, officer, admin], department_id uuid null, is_active bool, created_at)`

### 5.2 issue-service (`issue_db`)

- `categories(id, name unique)` seeded: Road Damage, Water Interruption, Waste Collection, Streetlight, Drainage, Other
- `reports(id uuid pk, citizen_id uuid, title, description, category_id, latitude, longitude, address_text null, photo_path null, status enum, created_at, updated_at)`

### 5.3 geo-service (`geo_db`, PostGIS)

- `report_locations(report_id uuid pk, geom geography(Point,4326), address_text, created_at)`
- `geocode_cache(key pk, response jsonb, created_at)`

### 5.4 workflow-service (`workflow_db`)

- `departments(id, name unique, description)` seeded: Roads, Water, Sanitation, Electricity, Drainage
- `assignments(id, report_id, department_id, officer_id null, assigned_by, assigned_at)`
- `status_history(id, report_id, from_status, to_status, changed_by, note, changed_at)`
- `report_cache(report_id, citizen_id, category, department_id null, status)` populated from events

### 5.5 notification-service (`notification_db`)

- `notifications(id, recipient_user_id, type, title, body, report_id null, is_read bool, created_at)`
- `user_contacts(user_id pk, email, role)` populated from `user.registered`

### 5.6 analytics-service (`analytics_db`)

- `report_facts(report_id pk, category, department_id null, department_name null, status, created_at, assigned_at null, resolved_at null, latitude, longitude)` updated only from events

---

## 6. Event Contracts (RabbitMQ)

- Exchange: `civiclink.events`, type `topic`, durable.
- Each consumer owns a durable queue named `<service>.<routing-key>` bound to the exchange, with a dead-letter queue `<service>.dlq`.
- Consumers must be **idempotent** (dedupe on `eventId`).

### 6.1 Envelope (all events)

```json
{
  "eventId": "uuid",
  "eventType": "report.status_changed",
  "version": 1,
  "occurredAt": "ISO-8601",
  "producer": "workflow-service",
  "data": { }
}
```

### 6.2 Events

| Routing key | Producer | Data fields | Consumers |
| --- | --- | --- | --- |
| `user.registered` | auth | `userId, email, fullName, role, departmentId?` | notification |
| `report.submitted` | issue | `reportId, citizenId, category, title, latitude, longitude, createdAt` | workflow, notification, analytics |
| `report.assigned` | workflow | `reportId, citizenId, departmentId, departmentName, officerId?, assignedBy` | notification, analytics |
| `report.status_changed` | workflow | `reportId, citizenId, fromStatus, toStatus, changedBy, note?` | notification, analytics, issue |

Each schema lives in `libs/event-contracts/schemas/<routing-key>.v1.json` and is validated on publish and on consume.

---

## 7. Functional Requirements

### 7.1 auth-service

- **FR-AUTH-01** Register a citizen with name, email, password (min 8 chars). Duplicate email returns 409.
- **FR-AUTH-02** Login returns a signed RS256 JWT (1 hour) containing `sub`, `role`, `departmentId`.
- **FR-AUTH-03** Expose `GET /.well-known/jwks.json` so other services verify tokens without calling auth.
- **FR-AUTH-04** Admin can create officer and admin accounts, assign officer to a department, deactivate users.
- **FR-AUTH-05** Passwords are hashed with bcrypt (cost 10 or more). Hashes are never returned.
- **FR-AUTH-06** Publish `user.registered` after successful registration or user creation.
- **FR-AUTH-07** Seed one admin account from environment variables on first start.

### 7.2 issue-service

- **FR-ISS-01** Authenticated citizen creates a report with title, description, category, latitude, longitude, optional photo (jpeg or png, max 5 MB).
- **FR-ISS-02** Before saving, call `geo-service` `POST /geo/validate`. If invalid, return 422.
- **FR-ISS-03** New reports start with status `Submitted`. Publish `report.submitted`.
- **FR-ISS-04** Citizen lists and views own reports. Admin lists all. Officer lists reports for their department by querying workflow's assignment data through `report.status_changed` and `report.assigned` sync, or by filtering on a stored `department_id` field updated via event.
- **FR-ISS-05** Serve photos and a thumbnail at `GET /reports/{id}/photo`.
- **FR-ISS-06** Consume `report.status_changed` to keep the local `status` current.
- **FR-ISS-07** Provide `GET /categories`.
- **FR-ISS-08** Support pagination and filtering by `status`, `category`, `from`, `to`.

### 7.3 geo-service

- **FR-GEO-01** `POST /geo/validate` checks latitude in \[-90, 90\], longitude in \[-180, 180\], and (configurable) a service-area bounding box.
- **FR-GEO-02** `GET /geo/nearby?lat&lng&radius` returns report locations within radius metres using PostGIS.
- **FR-GEO-03** `GET /geo/reverse?lat&lng` returns an address string via Nominatim, cached in `geocode_cache`, with a User-Agent header and a 1 request per second limit.
- **FR-GEO-04** `GET /geo/markers?bbox=...&category=...` returns lightweight marker data for the map. Marker data is built from `report.submitted` events consumed by geo-service (add `geo-service` to that event's consumers).

### 7.4 workflow-service

- **FR-WF-01** Admin CRUD for departments.
- **FR-WF-02** Admin assigns a report to a department and optionally an officer. Publish `report.assigned`. If the report is `Submitted`, automatically transition to `Assigned` and publish `report.status_changed`.
- **FR-WF-03** Status transitions follow the state machine below. Invalid transitions return 409.
- **FR-WF-04** Officers may change status only for reports assigned to them (or to their department when no officer is set).
- **FR-WF-05** Every transition is stored in `status_history` with an optional note. `Resolved` and `Rejected` require a note.
- **FR-WF-06** `GET /workflow/reports/{id}/history` returns the timeline, visible to the owning citizen, assigned officer and admin.
- **FR-WF-07** Consume `report.submitted` to populate `report_cache`.

**Status state machine**

```mermaid
stateDiagram-v2
  [*] --> Submitted
  Submitted --> Assigned
  Submitted --> Rejected
  Assigned --> InProgress
  Assigned --> Rejected
  InProgress --> Resolved
  InProgress --> Assigned: reassign
  Resolved --> [*]
  Rejected --> [*]
```

### 7.5 notification-service

- **FR-NOT-01** On `report.submitted`: notify the citizen (confirmation).
- **FR-NOT-02** On `report.assigned`: notify the assigned officer (or all officers of the department) and the citizen.
- **FR-NOT-03** On `report.status_changed`: notify the citizen with the new status and note.
- **FR-NOT-04** On `user.registered`: store contact info and send a welcome email.
- **FR-NOT-05** Every notification is stored in-app and emailed through SMTP.
- **FR-NOT-06** `GET /notifications` lists the caller's notifications. `PATCH /notifications/{id}/read` marks one read. `GET /notifications/unread-count`.
- **FR-NOT-07** Email templates are plain files in `templates/` and are reusable by event type.
- **FR-NOT-08** Failed deliveries are retried 3 times, then sent to the dead-letter queue.

### 7.6 analytics-service

- **FR-AN-01** Maintain `report_facts` only from events (no calls to other services' databases).
- **FR-AN-02** `GET /analytics/summary` accepts `from, to, category, departmentId, status` and returns totals by status, by category, by department, and average resolution time in hours.
- **FR-AN-03** `GET /analytics/reports` returns the filtered list with pagination.
- **FR-AN-04** `GET /analytics/export?format=pdf|xlsx` with the same filters returns a file download.
- **FR-AN-05** Officers see only their department. Admins see all.

### 7.7 web-frontend

- **FR-UI-01** Pages: Login, Register, Citizen Dashboard, New Report, Report Detail (with timeline), Officer Queue, Admin Users, Admin Departments, Admin Assignment, Analytics, Notifications, Map View.
- **FR-UI-02** New Report page uses react-leaflet: click or drag a marker to choose a location, shown with a reverse-geocoded address.
- **FR-UI-03** Map View shows all visible reports as markers coloured by status, with a popup linking to the detail page.
- **FR-UI-04** Role-based routing: users only see pages their role allows.
- **FR-UI-05** Notification bell with unread count, polling every 30 seconds.
- **FR-UI-06** Analytics page has filters, summary cards, simple charts (Recharts) and Export PDF / Export Excel buttons.
- **FR-UI-07** All requests go to the gateway base URL from an environment variable.

---

## 8. External Interface Specification (REST)

All paths are exposed through the gateway under `/api/<service>/...`. All bodies are JSON unless stated. All protected endpoints require `Authorization: Bearer <jwt>`. Errors use `{ "error": { "code": "STRING", "message": "STRING" } }`.

### 8.1 auth-service

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| POST | `/auth/register` | none | Citizen registration |
| POST | `/auth/login` | none | Returns `{ token, user }` |
| GET | `/auth/me` | any | Current user |
| GET | `/users` | admin | List users |
| POST | `/users` | admin | Create officer or admin |
| PATCH | `/users/{id}` | admin | Update role, department, active flag |
| GET | `/.well-known/jwks.json` | none | Public keys |
| GET | `/health` | none | Liveness |

### 8.2 issue-service

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| POST | `/reports` | citizen, admin | Multipart create |
| GET | `/reports` | any | Role-scoped list with filters |
| GET | `/reports/{id}` | owner, officer, admin | Detail |
| GET | `/reports/{id}/photo` | owner, officer, admin | Image |
| GET | `/categories` | any | Categories |
| GET | `/health` | none | Liveness |

### 8.3 geo-service

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| POST | `/geo/validate` | service or any | `{ latitude, longitude }` to `{ valid, reason? }` |
| GET | `/geo/nearby` | any | Nearby locations |
| GET | `/geo/reverse` | any | Address lookup |
| GET | `/geo/markers` | any | Map markers |
| GET | `/health` | none | Liveness |

### 8.4 workflow-service

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| GET/POST | `/departments` | any / admin | List, create |
| PATCH/DELETE | `/departments/{id}` | admin | Update, delete |
| POST | `/workflow/reports/{id}/assign` | admin | `{ departmentId, officerId? }` |
| POST | `/workflow/reports/{id}/status` | officer, admin | `{ toStatus, note? }` |
| GET | `/workflow/reports/{id}/history` | owner, officer, admin | Timeline |
| GET | `/workflow/queue` | officer | Reports for the officer's assignment or department |
| GET | `/health` | none | Liveness |

### 8.5 notification-service

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| GET | `/notifications` | any | Own notifications |
| GET | `/notifications/unread-count` | any | Count |
| PATCH | `/notifications/{id}/read` | any | Mark read |
| GET | `/health` | none | Liveness |

### 8.6 analytics-service

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| GET | `/analytics/summary` | officer, admin | Aggregates |
| GET | `/analytics/reports` | officer, admin | Filtered list |
| GET | `/analytics/export` | officer, admin | PDF or XLSX download |
| GET | `/health` | none | Liveness |

Each service must serve its spec at `GET /docs` (Swagger UI) and keep the source file at `services/<name>/openapi.yaml`.

---

## 9. Non-Functional Requirements

| ID | Requirement |
| --- | --- |
| NFR-01 | **Modularity:** no service imports code from another service. Only `libs/*` may be shared. |
| NFR-02 | **Data ownership:** each service connects only to its own database. |
| NFR-03 | **Security:** passwords hashed, JWT verified on every protected endpoint, input validated, file type and size checked, secrets only via environment variables. |
| NFR-04 | **Resilience:** if notification-service is down, report submission must still succeed (events queue up). Services retry RabbitMQ connection on start with backoff. |
| NFR-05 | **Performance:** list endpoints respond in under 500 ms for 10,000 reports on the demo machine. |
| NFR-06 | **Observability:** each service logs JSON lines with a correlation id and exposes `/health`. |
| NFR-07 | **Portability:** whole system starts with `docker compose up --build` on a clean machine. |
| NFR-08 | **Maintainability:** ESLint and Prettier configured at repo root. |
| NFR-09 | **Usability:** UI works at 360 px width and above. |

---

## 10. Repository Structure

```
civic-link/
  docker-compose.yml
  .env.example
  README.md
  package.json                # npm workspaces
  libs/
    auth-middleware/
    event-contracts/
  services/
    auth-service/    (src/, tests/, openapi.yaml, Dockerfile, package.json)
    issue-service/
    geo-service/
    workflow-service/
    notification-service/
    analytics-service/
  gateway/            (traefik or nginx config)
  web-frontend/       (React app, Dockerfile)
  docs/
    SRS.md
    REUSE.md
    DECISIONS.md
    diagrams/
      component-diagram.puml
      deployment-diagram.puml
      sequence-status-change.puml
  tests/
    e2e/              (cross-service integration test)
```

Every service follows the same internal layout: `src/routes`, `src/controllers`, `src/services`, `src/repositories`, `src/events` (publishers, consumers), `src/config`, `src/app.js` (exports the Express app for Supertest), `src/server.js` (starts it).

---

## 11. Deployment Specification

### 11.1 Docker

- Each service and the frontend has its own multi-stage `Dockerfile` (Node 20 alpine). The frontend builds with Vite and serves static files through Nginx.
- Each image runs as a non-root user and has a `HEALTHCHECK`.

### 11.2 Docker Compose

`docker-compose.yml` defines: `postgres` (postgis image, init script creating `auth_db, issue_db, geo_db, workflow_db, notification_db, analytics_db`), `rabbitmq` (management image), `mailpit`, all six backend services, `web-frontend`, `api-gateway`. Use `depends_on` with `condition: service_healthy`. Use named volumes for Postgres data and issue photos.

### 11.3 Environment Variables (in `.env.example`)

```
POSTGRES_USER, POSTGRES_PASSWORD
RABBITMQ_URL=amqp://guest:guest@rabbitmq:5672
AUTH_JWKS_URL=http://auth-service:3001/.well-known/jwks.json
JWT_PRIVATE_KEY_PATH, JWT_PUBLIC_KEY_PATH
ADMIN_EMAIL, ADMIN_PASSWORD
GEO_SERVICE_URL=http://geo-service:3003
ISSUE_SERVICE_URL=http://issue-service:3002
SMTP_HOST=mailpit, SMTP_PORT=1025, MAIL_FROM
SERVICE_AREA_BBOX=minLng,minLat,maxLng,maxLat
NOMINATIM_BASE_URL, NOMINATIM_USER_AGENT
```

---

## 12. Testing Requirements

| ID | Level | Requirement |
| --- | --- | --- |
| TST-01 | Unit | Each service has Jest unit tests for business logic: state machine, validation, permission checks, filter building, event handlers. Target 70 percent line coverage on `src/services`. |
| TST-02 | API | Each service has Supertest tests against its exported Express app for every endpoint, covering success, validation failure, 401 and 403. |
| TST-03 | Contract | At least one per service: responses validated against `openapi.yaml` using `jest-openapi`. Event payloads validated against JSON Schemas in `libs/event-contracts`. |
| TST-04 | Integration | Using Testcontainers or the Compose test profile: workflow publishes `report.status_changed` and the notification-service stores a notification. |
| TST-05 | End to end | Script in `tests/e2e` executes the primary scenario in Section 13 through the gateway. |
| TST-06 | Resilience | Stop notification-service, submit a report (must succeed), restart notification-service, confirm the notification appears. |

`npm test` at repo root runs all unit and API tests. `npm run test:e2e` runs the end-to-end scenario against a running Compose stack.

---

## 13. Acceptance Scenario (primary end-to-end test)

1. Admin logs in with seeded credentials.
2. Admin creates officer `officer1` in the Roads department.
3. Citizen registers and logs in. A welcome email appears in Mailpit.
4. Citizen submits a Road Damage report with a photo and a map location. Response is 201, status `Submitted`. Citizen receives a confirmation notification.
5. Admin assigns the report to Roads and `officer1`. Status becomes `Assigned`. Citizen and officer are notified.
6. Officer moves the report to `In Progress`, then to `Resolved` with a note. Citizen is notified each time. The timeline shows all steps.
7. Admin opens analytics, filters by category Road Damage, sees count 1 resolved, and downloads both PDF and XLSX files that open correctly.
8. A citizen attempting to call `/workflow/reports/{id}/status` receives 403.

---

## 14. Agent Build Plan (strict order)

**Phase 0: Foundation**

- Create the repo structure, npm workspaces, ESLint, Prettier, `.env.example`.
- Write `docker-compose.yml` with postgres, rabbitmq, mailpit and the DB init script.
- Build `libs/event-contracts` (schemas, publish and consume helpers, envelope validation).
- *Check:* `docker compose up postgres rabbitmq mailpit` is healthy.

**Phase 1: auth-service and auth-middleware**

- Write `openapi.yaml`, implement FR-AUTH-01 to 07, build `libs/auth-middleware`.
- *Check:* TST-01 to 03 pass for auth; a token verifies through JWKS in a sample protected route.

**Phase 2: geo-service**

- Implement FR-GEO-01 to 04 with PostGIS and the Nominatim cache.
- *Check:* validate, nearby and reverse tests pass (mock Nominatim in tests).

**Phase 3: issue-service**

- Implement FR-ISS-01 to 08, with calls to geo-service and publishing `report.submitted`.
- *Check:* a report is created, the event appears in RabbitMQ, photo upload works.

**Phase 4: workflow-service**

- Implement FR-WF-01 to 07 including the state machine and events.
- *Check:* the full transition table is unit tested, including invalid transitions.

**Phase 5: notification-service**

- Implement FR-NOT-01 to 08.
- *Check:* TST-04 passes; emails visible in Mailpit.

**Phase 6: analytics-service**

- Implement FR-AN-01 to 05.
- *Check:* summary numbers match a seeded dataset; PDF and XLSX download and open.

**Phase 7: api-gateway and web-frontend**

- Configure routes `/api/<service>/*`. Implement FR-UI-01 to 07.
- *Check:* the whole of Section 13 works manually in the browser.

**Phase 8: Hardening and documentation**

- Run TST-05 and TST-06. Fix failures.
- Produce `docs/REUSE.md`, `docs/DECISIONS.md`, `README.md` (run, test and demo instructions).
- Produce diagrams listed in Section 16.
- *Check:* a fresh clone plus `docker compose up --build` reaches a working system.

---

## 15. Traceability to Course Requirements

| Course requirement | Evidence in this project |
| --- | --- |
| At least five components | Six backend services, frontend, gateway (Section 3.2) |
| Provided and required interfaces | Section 3.4 and Sections 6 and 8 |
| Reuse of existing software | Section 4 and `docs/REUSE.md` |
| Component composition | Additive composition through gateway routing and event-driven interaction |
| Integration | REST plus RabbitMQ, validated by TST-03 and TST-04 |
| Testing | Section 12 |
| Independent container deployment | One Dockerfile per component, Compose file (Section 11) |
| Interface documentation | `openapi.yaml` per service and event JSON Schemas |
| UML diagrams | Section 16 |

---

## 16. Required Documentation Deliverables

1. **UML component diagram** (`docs/diagrams/component-diagram.puml`): every component from Section 3.2, lollipop (provided) and socket (required) interfaces from Section 3.4, and dependencies on RabbitMQ and PostgreSQL.
2. **UML deployment diagram**: containers, ports, volumes and network.
3. **Sequence diagram**: status change from officer click through workflow, RabbitMQ, notification, and email.
4. **API documentation**: Swagger UI at `/docs` per service plus the `openapi.yaml` files.
5. **Event catalogue**: Section 6 plus the JSON Schemas.
6. **README**: setup, environment variables, how to run tests, demo credentials.
7. **GitHub repository** with meaningful commit history and a branch per service (suggested).

---

## 17. Suggested Team Allocation (6 members)

| Member | Primary ownership |
| --- | --- |
| Member 1 | auth-service, auth-middleware, gateway |
| Member 2 | issue-service |
| Member 3 | geo-service, map parts of frontend |
| Member 4 | workflow-service |
| Member 5 | notification-service, event-contracts |
| Member 6 | analytics-service, Docker Compose, testing and documentation |

The frontend is shared; each member builds the pages for the service they own.

---

## 18. Open Decisions the Agent May Resolve Itself

Record every choice in `docs/DECISIONS.md`.

- Prisma versus plain `pg` and migration tool (default: `node-pg-migrate`).
- Gateway choice (default: Nginx for simplicity, Traefik if dynamic routing is preferred).
- TypeScript versus JavaScript (default: JavaScript with JSDoc, unless the team prefers TypeScript).
- Service area bounding box (default: whole world, configurable).
