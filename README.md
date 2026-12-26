# CivicLink

**A microservice-based citizen issue reporting and public service management system**

CivicLink enables citizens to report local problems (damaged roads, water interruptions, uncollected waste, broken streetlights, blocked drainage) with descriptions, categories, photos, and map locations. Administrators assign reports to departments and officers. Officers progress and resolve reports. All parties receive real-time in-app and email notifications throughout the report lifecycle.

The system demonstrates component-based architecture with eleven independently containerised components: six custom Node.js microservices, a React frontend, an Nginx API gateway, and three infrastructure services (PostgreSQL with PostGIS, RabbitMQ, and Mailpit).

---

## Quick Start

### Prerequisites

- **Docker Desktop** (with Compose v2) — [Download](https://docs.docker.com/get-docker/)
- **Node.js 20** — [Download](https://nodejs.org/) (required only for running tests locally)

### From a Fresh Clone

```bash
# 1. Clone the repository
git clone <repository-url>
cd component-proj

# 2. Copy the example environment file (default passwords work for local dev)
cp .env.example .env

# 3. Build and start the full stack
docker compose up --build
```

**Wait for all services to report healthy** (typically 60-90 seconds). The system is ready when you see:

```
civiclink-auth-service           | {"service":"auth-service","msg":"Listening on port 3001"}
civiclink-issue-service          | {"service":"issue-service","msg":"Listening on port 3002"}
civiclink-geo-service            | {"service":"geo-service","msg":"Listening on port 3003"}
civiclink-workflow-service       | {"service":"workflow-service","msg":"Listening on port 3004"}
civiclink-notification-service   | {"service":"notification-service","msg":"Listening on port 3005"}
civiclink-analytics-service      | {"service":"analytics-service","msg":"Listening on port 3006"}
```

### Access Points

| Service         | URL                    | Purpose                           |
| --------------- | ---------------------- | --------------------------------- |
| **Web UI**      | http://localhost:3000  | Main application interface        |
| **API Gateway** | http://localhost:8080  | REST API entry point              |
| **Mailpit UI**  | http://localhost:8025  | View captured outbound emails     |
| **RabbitMQ UI** | http://localhost:15672 | Message broker management console |

---

## Demo Credentials

**Login credentials for the pre-seeded administrator account:** `admin@civiclink.local / Admin1234!`

| Role  | Email                   | Password     |
| ----- | ----------------------- | ------------ |
| Admin | `admin@civiclink.local` | `Admin1234!` |

The admin account is automatically seeded on first startup. Use it to:

- Create officer accounts and assign them to departments
- Assign reports to departments and officers
- View system-wide analytics
- Manage users and departments

**Additional test accounts** can be registered via the UI:

- **Citizens**: Self-register at `/register` to submit reports
- **Officers**: Created by admins via the Admin Users page

---

## Running Tests

Install workspace dependencies first (required only once):

```bash
npm install
```

### Test Commands

| Command                    | What it runs                                                             | Requirements          |
| -------------------------- | ------------------------------------------------------------------------ | --------------------- |
| `npm test`                 | ESLint + Prettier check, then all unit and API tests with coverage       | Node.js 20 + Docker   |
| `npm run test:integration` | Integration tests (Testcontainers — workflow → notification event flow)  | Node.js 20 + Docker   |
| `npm run test:e2e`         | End-to-end tests through the gateway against a running Compose stack     | Node.js 20 + Docker   |
| `npm run seed:load`        | Seeds 10,000 reports into the running stack (for performance validation) | Running Compose stack |
| `npm run load:check`       | Measures p95 response time on list endpoints (target ≤ 500 ms)           | Running Compose stack |

> **Note:** `test:integration` and `test:e2e` require Docker to be running.  
> **Note:** `test:e2e` requires a fully started Compose stack (`docker compose up --build`).

### Expected Results

- **Unit + API tests**: All services should achieve ≥70% line coverage
- **Integration tests**: Workflow → Notification event flow completes successfully
- **E2E tests**: Primary scenario (citizen registers → submits report → officer resolves → analytics export) passes
- **Load test**: p95 response time on `/api/reports` and `/api/analytics/reports` ≤ 500 ms with 10,000 seeded reports

### Service Standards Verification

Verify that all backend services meet the cross-cutting requirements for observability, documentation, and health checks:

```bash
# Quick verification (static + runtime checks)
npm run verify:standards

# Comprehensive verification (includes dependency validation)
npm run verify:standards:full
```

These commands verify that all six backend services have:

- An `openapi.yaml` file documenting all endpoints
- Swagger UI mounted at `GET /docs`
- JSON structured logging with correlation IDs via `pino`
- A `GET /health` endpoint returning `{ status: 'ok' }`

See `docs/SERVICE-STANDARDS-VERIFICATION.md` for details.

---

## Environment Variable Reference

CivicLink uses environment variables for all configuration. The `.env.example` file contains sensible defaults for local development.

### Database Configuration

| Variable                    | Purpose                                                 | Default                                                        |
| --------------------------- | ------------------------------------------------------- | -------------------------------------------------------------- |
| `POSTGRES_USER`             | PostgreSQL superuser name                               | `civiclink`                                                    |
| `POSTGRES_PASSWORD`         | PostgreSQL superuser password                           | `changeme`                                                     |
| `AUTH_DATABASE_URL`         | Connection string for auth-service database             | `postgres://auth_svc:changeme@postgres:5432/auth_db`           |
| `ISSUE_DATABASE_URL`        | Connection string for issue-service database            | `postgres://issue_svc:changeme@postgres:5432/issue_db`         |
| `GEO_DATABASE_URL`          | Connection string for geo-service database (PostGIS)    | `postgres://geo_svc:changeme@postgres:5432/geo_db`             |
| `WORKFLOW_DATABASE_URL`     | Connection string for workflow-service database         | `postgres://workflow_svc:changeme@postgres:5432/workflow_db`   |
| `NOTIFICATION_DATABASE_URL` | Connection string for notification-service database     | `postgres://notif_svc:changeme@postgres:5432/notification_db`  |
| `ANALYTICS_DATABASE_URL`    | Connection string for analytics-service database        | `postgres://analytics_svc:changeme@postgres:5432/analytics_db` |
| `AUTH_DB_PASSWORD`          | Password for `auth_svc` role (used by init script)      | `changeme`                                                     |
| `ISSUE_DB_PASSWORD`         | Password for `issue_svc` role (used by init script)     | `changeme`                                                     |
| `GEO_DB_PASSWORD`           | Password for `geo_svc` role (used by init script)       | `changeme`                                                     |
| `WORKFLOW_DB_PASSWORD`      | Password for `workflow_svc` role (used by init script)  | `changeme`                                                     |
| `NOTIF_DB_PASSWORD`         | Password for `notif_svc` role (used by init script)     | `changeme`                                                     |
| `ANALYTICS_DB_PASSWORD`     | Password for `analytics_svc` role (used by init script) | `changeme`                                                     |

> **Security Note:** Each service connects to its own database with a dedicated role. The init script creates these roles and revokes `CONNECT` permission from `PUBLIC` to enforce isolation (NFR-02).

### Service Ports

| Variable            | Service              | Internal Port |
| ------------------- | -------------------- | ------------- |
| `AUTH_PORT`         | auth-service         | 3001          |
| `ISSUE_PORT`        | issue-service        | 3002          |
| `GEO_PORT`          | geo-service          | 3003          |
| `WORKFLOW_PORT`     | workflow-service     | 3004          |
| `NOTIFICATION_PORT` | notification-service | 3005          |
| `ANALYTICS_PORT`    | analytics-service    | 3006          |

### RabbitMQ

| Variable        | Purpose                                               | Default                                   |
| --------------- | ----------------------------------------------------- | ----------------------------------------- |
| `RABBITMQ_URL`  | AMQP connection string for event publishing/consuming | `amqp://civiclink:changeme@rabbitmq:5672` |
| `RABBITMQ_USER` | RabbitMQ admin username                               | `civiclink`                               |
| `RABBITMQ_PASS` | RabbitMQ admin password                               | `changeme`                                |

### Authentication / JWT

| Variable               | Purpose                                                   | Default                                          |
| ---------------------- | --------------------------------------------------------- | ------------------------------------------------ |
| `AUTH_JWKS_URL`        | JWKS endpoint URL (used by other services to verify JWTs) | `http://auth-service:3001/.well-known/jwks.json` |
| `JWT_PRIVATE_KEY_PATH` | Path where RSA-2048 private key is stored                 | `/app/keys/jwt-private.pem`                      |
| `JWT_PUBLIC_KEY_PATH`  | Path where RSA-2048 public key is stored                  | `/app/keys/jwt-public.pem`                       |
| `ADMIN_EMAIL`          | Email for the auto-seeded admin account                   | `admin@civiclink.local`                          |
| `ADMIN_PASSWORD`       | Password for the auto-seeded admin account                | `Admin1234!`                                     |

> **Note:** The RSA key pair is generated automatically on first startup if the files don't exist. Keys are persisted in the `jwt-keys` Docker volume.

### Inter-Service URLs

| Variable            | Purpose                                                 | Default                     |
| ------------------- | ------------------------------------------------------- | --------------------------- |
| `GEO_SERVICE_URL`   | Base URL for geo-service (called by issue-service)      | `http://geo-service:3003`   |
| `ISSUE_SERVICE_URL` | Base URL for issue-service (called by workflow-service) | `http://issue-service:3002` |

### SMTP (Email)

| Variable    | Purpose                      | Default   |
| ----------- | ---------------------------- | --------- |
| `SMTP_HOST` | Mailpit SMTP server hostname | `mailpit` |
| `SMTP_PORT` | Mailpit SMTP server port     | `1025`    |

> **Note:** Mailpit is used in development to capture all outbound emails. Access the web UI at http://localhost:8025 to view sent messages.

### Geo Service

| Variable               | Purpose                                                                    | Default                               |
| ---------------------- | -------------------------------------------------------------------------- | ------------------------------------- |
| `SERVICE_AREA_BBOX`    | Bounding box for valid coordinates (format: `minLng,minLat,maxLng,maxLat`) | `32.9,3.4,48.0,15.0` (Ethiopia)       |
| `NOMINATIM_BASE_URL`   | Base URL for the Nominatim reverse-geocoding API                           | `https://nominatim.openstreetmap.org` |
| `NOMINATIM_USER_AGENT` | User-Agent header sent to Nominatim (required by usage policy)             | `CivicLink/1.0`                       |

> **Note:** The default service area is **Ethiopia**, and the New Report and Map pages open centred on Addis Ababa. To change the area, edit `SERVICE_AREA_BBOX` in `.env` (`minLng,minLat,maxLng,maxLat`) and restart `geo-service`. Existing checkouts with an older `.env` must update that line manually.

### Frontend (Build-Time)

| Variable            | Purpose                                                                         | Default                 |
| ------------------- | ------------------------------------------------------------------------------- | ----------------------- |
| `VITE_API_BASE_URL` | API gateway URL baked into the frontend bundle at build time (Docker build arg) | `http://localhost:8080` |

> **Note:** This is a **Docker build argument**, not a runtime environment variable. It must be passed in `docker-compose.yml` under `build.args`.

---

## Swagger UI / API Documentation

Each backend service exposes interactive OpenAPI documentation at `/docs`. Access them through the gateway:

| Service                  | Swagger UI URL                            |
| ------------------------ | ----------------------------------------- |
| **auth-service**         | http://localhost:8080/docs/auth/          |
| **issue-service**        | http://localhost:8080/docs/issues/        |
| **geo-service**          | http://localhost:8080/docs/geo/           |
| **workflow-service**     | http://localhost:8080/docs/workflow/      |
| **notification-service** | http://localhost:8080/docs/notifications/ |
| **analytics-service**    | http://localhost:8080/docs/analytics/     |

Each Swagger UI provides:

- Full endpoint list with request/response schemas
- Interactive "Try it out" functionality
- Authentication header controls (paste your JWT Bearer token)
- Example request bodies

---

## Architecture Overview

```
┌─────────────────┐
│  web-frontend   │  React 18 + Vite + react-leaflet
│    :3000        │  Served by Nginx in production
└────────┬────────┘
         │
         ▼
┌─────────────────┐
│   api-gateway   │  Nginx reverse proxy
│     :8080       │  Routes by URI prefix, adds CORS
└────────┬────────┘
         │
         ├──────► auth-service      :3001  (JWT signing, user management)
         ├──────► issue-service     :3002  (Report CRUD, photo handling)
         ├──────► geo-service       :3003  (Coordinate validation, PostGIS queries)
         ├──────► workflow-service  :3004  (Departments, assignments, state machine)
         ├──────► notification-svc  :3005  (In-app + email notifications)
         └──────► analytics-service :3006  (Event-sourced reporting, PDF/Excel export)

                  ┌────────────────────────────────────────┐
                  │  RabbitMQ Topic Exchange               │
                  │  (civiclink.events)                    │
                  │  • 15 consumer queues + 5 DLQs         │
                  │  • Durable, persistent messages        │
                  │  • At-least-once delivery guarantee    │
                  └────────────────────────────────────────┘
                           ▲                  │
                           │ publishes        │ consumes
                           │                  ▼
           ┌───────────────┴────────────────────────────────────┐
           │  Services communicate asynchronously via events:   │
           │  • user.registered, user.updated                   │
           │  • report.submitted, report.assigned               │
           │  • report.status_changed                           │
           └────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────────┐
│  PostgreSQL + PostGIS  :5432                                    │
│  • 6 databases (auth_db, issue_db, geo_db, workflow_db, etc.)   │
│  • Per-service roles with isolated permissions                  │
│  • PostGIS extension enabled in geo_db                          │
│  • Transactional outbox pattern for reliable event publishing   │
└─────────────────────────────────────────────────────────────────┘

┌─────────────────┐
│  Mailpit  :1025 │  SMTP catcher for development
│  Web UI:  :8025 │  View all outbound emails
└─────────────────┘
```

### Key Architectural Patterns

- **Transactional Outbox**: Events written to a local `outbox` table in the same transaction as business data
- **Idempotent Consumers**: `processed_events` table prevents duplicate processing
- **At-Least-Once Delivery**: RabbitMQ publisher confirms + retry-by-republish with exponential backoff
- **Service Isolation**: Each service owns its database; no cross-service DB access
- **Event-Driven Sync**: Workflow and notification services maintain local caches populated from events

### Documentation

For detailed architecture documentation see:

- **Component diagram**: `docs/diagrams/component-diagram.puml` (shows provided/required interfaces)
- **Deployment diagram**: `docs/diagrams/deployment-diagram.puml` (containers, ports, volumes, network)
- **Sequence diagram**: `docs/diagrams/sequence-status-change.puml` (officer → workflow → RabbitMQ → notification → email)
- **Decisions log**: `docs/DECISIONS.md` (every architectural decision with rationale)
- **Reuse catalog**: `docs/REUSE.md` (all 31 reused components with integration details)

---

## License

This project was developed as a Software Component Design course deliverable.
