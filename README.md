# CivicLink

**Citizen issue reporting and public service management platform**

CivicLink lets residents report local problems — such as damaged roads, water interruptions, uncollected waste, broken streetlights, or blocked drainage — with a description, category, map location, and optional photo. Administrators assign reports to departments and officers, officers work them through to resolution, and everyone receives in-app and email updates along the way.

The project is built as **six microservices** behind an Nginx API gateway, with a React frontend and supporting infrastructure, all wired together with Docker Compose.

---

## Components & Tech Stack

| Layer                 | Component                                                                                              | Purpose                                                                              |
| --------------------- | ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| **Web frontend**      | React 18, Vite 5, React Router 6, Tailwind CSS 3, Heroicons, Public Sans, Recharts, Axios              | Role-based UI for citizens, officers, and admins                                     |
| **Maps & geodata**    | Leaflet, react-leaflet, OpenStreetMap tiles, Nominatim reverse geocoding                               | Pick and display report locations; resolve coordinates to street addresses           |
| **API gateway**       | Nginx (`nginx:alpine`)                                                                                 | Single HTTP entry point on port 8080; routes `/api/*` and Swagger docs, handles CORS |
| **Microservices**     | Node.js 20, Express, Zod validation, Pino logging, Swagger UI, PostgreSQL (`pg`), RabbitMQ (`amqplib`) | Six independently deployable backend services (see below)                            |
| **Shared packages**   | `@civic-link/service-kit`, `@civic-link/event-contracts`, `@civic-link/auth-middleware`                | Common logging/errors/health checks, messaging contracts/outbox, JWT auth middleware |
| **Database**          | PostgreSQL 16 + PostGIS 3.4                                                                            | One database and role per service; PostGIS extension for spatial queries in `geo_db` |
| **Message broker**    | RabbitMQ 3 (management image)                                                                          | Durable topic exchange `civiclink.events` for asynchronous service-to-service events |
| **Email (local dev)** | Mailpit                                                                                                | Captures outbound notification emails; inspect them in a web inbox                   |
| **Photo storage**     | Cloudinary (optional)                                                                                  | Stores uploaded report photos after `multer` + `sharp` process them                  |
| **Testing**           | Vitest + React Testing Library (frontend), Jest + Supertest (services), Testcontainers, Jest E2E       | Unit, API, integration, and end-to-end tests                                         |

---

## Microservices

| Service                  | Port | Responsibility                                                                                                  | Database           | API prefix / docs                                   |
| ------------------------ | ---- | --------------------------------------------------------------------------------------------------------------- | ------------------ | --------------------------------------------------- |
| **auth-service**         | 3001 | Register/login, RSA-signed JWTs and JWKS endpoint, admin user management (create/update officers), seeded admin | `auth_db`          | `/api/auth`, `/api/users`, `/.well-known/jwks.json` |
| **issue-service**        | 3002 | Report CRUD, categories, multipart photo upload and processing, calls geo-service to validate and geocode       | `issue_db`         | `/api/reports`, `/api/categories`                   |
| **geo-service**          | 3003 | Validates coordinates against `SERVICE_AREA_BBOX`, reverse geocodes via Nominatim, serves PostGIS map markers   | `geo_db` (PostGIS) | `/api/geo`                                          |
| **workflow-service**     | 3004 | Departments, report assignment to department/officer, status state machine, officer queue, status history       | `workflow_db`      | `/api/departments`, `/api/workflow`                 |
| **notification-service** | 3005 | Event-driven in-app notifications, unread counts, mark-as-read, email notifications via SMTP                    | `notification_db`  | `/api/notifications`                                |
| **analytics-service**    | 3006 | Event-fed reporting read model, summary and report statistics, PDF and XLSX export                              | `analytics_db`     | `/api/analytics`                                    |

Each service also exposes `GET /health` and interactive OpenAPI docs at `/docs` (proxied through the gateway).

### Shared Packages (`libs/`)

- **`service-kit`** — shared Express middleware helpers, Pino structured JSON logger, correlation IDs, error handling, health router, migrations runner, and HTTP client with timeout/retry helpers.
- **`event-contracts`** — RabbitMQ topology (`civiclink.events` exchange, queues, DLQs), AJV event schemas, transactional outbox relay, and idempotent consumer support (`processed_events`).
- **`auth-middleware`** — verifies JWTs from the auth-service JWKS endpoint and enforces role-based access (`requireAuth(['admin'])`, etc.).

### Event-Driven Communication

Services communicate synchronously for request/response calls (for example, issue-service calls geo-service) and asynchronously through RabbitMQ for side effects. Events are written to a transactional **outbox** table in the same database transaction as the business change, then relayed to RabbitMQ. Consumers are idempotent and use dead-letter queues for failures.

Events include: `user.registered`, `user.updated`, `report.submitted`, `report.assigned`, and `report.status_changed`.

---

## Architecture

```text
Browser
  │
  ▼
web-frontend :3000 ──► api-gateway :8080
                              │
        ┌──────────┬──────────┼──────────┬──────────────┬───────────┐
        ▼          ▼          ▼          ▼              ▼           ▼
      auth       issue       geo      workflow     notification  analytics
      :3001      :3002      :3003       :3004          :3005       :3006
        │          │          │           │              │           │
        └──────────┴──────────┴─────┬─────┴──────────────┴───────────┘
                                     ▼
                    PostgreSQL + PostGIS :5432
                    (6 isolated databases, one role each)
                                     ▲
                                     │ outbox / consumers
                                     ▼
                    RabbitMQ :5672 (civiclink.events)
                                     │
                                     ▼
                    Mailpit :1025 (SMTP) / :8025 (UI)
```

**Report lifecycle:** `Submitted → Assigned → InProgress → Resolved` or `Rejected` (resolving or rejecting requires a note). The workflow-service owns assignments and status history; issue-service and geo-service update their local read models from events; notification-service sends in-app and email updates; analytics-service maintains the event-fed facts table.

Detailed documentation is in:

- `docs/DECISIONS.md` — architectural decisions and rationale
- `docs/REUSE.md` — reused components and integration details
- `docs/diagrams/` — component, deployment, and sequence diagrams
- `docs/SERVICE-STANDARDS-VERIFICATION.md` — health, docs, logging, and OpenAPI standards

---

## Project Structure

```text
component-proj/
├── web-frontend/             # React + Vite SPA (Tailwind, Leaflet, Recharts)
├── gateway/                  # Nginx API gateway configuration
├── services/
│   ├── auth-service/         # Auth, users, JWT/JWKS
│   ├── issue-service/        # Reports, categories, photos
│   ├── geo-service/          # Coordinate validation, map data, geocoding
│   ├── workflow-service/     # Departments, assignments, statuses
│   ├── notification-service/ # In-app + email notifications
│   └── analytics-service/    # Reporting read model + PDF/XLSX export
├── libs/                     # Shared packages (service-kit, event-contracts, auth-middleware)
├── db-init/                  # PostgreSQL roles, databases, PostGIS setup
├── rabbitmq/                 # Broker config and queue/exchange definitions
├── tests/                    # Integration (Testcontainers) and E2E tests
├── scripts/                  # Standards verification, load seeding/checks
├── docs/                     # Architecture docs and diagrams
├── docker-compose.yml        # Full local stack
└── .env.example              # Environment template
```

---

## Run Locally

### Prerequisites

- **Docker Desktop** (Compose v2) installed and running in Linux containers mode
- **Git**
- **Node.js 20** — only needed for running tests or local tooling, not for running the app
- Free ports: `3000`, `8080`, `8025`, `15672`, `5672`, `1025`, `3001–3006`
- Internet access on the first build to pull Docker images/packages

### Quick Start

```bash
git clone https://github.com/itsfornothing/component-project.git
cd component-project
cp .env.example .env
docker compose up -d --build
docker compose ps
```

On Windows PowerShell, copy the env file with:

```powershell
Copy-Item .env.example .env
```

Wait until all **11 containers** show `healthy` (the first build may take a few minutes). Then open **http://localhost:3000**.

`docker compose down` stops the stack while keeping data; `docker compose down -v` stops it and wipes the database, broker, and JWT key volumes for a clean reset.

### Access Points

| Service            | URL                            | Notes                                                                            |
| ------------------ | ------------------------------ | -------------------------------------------------------------------------------- |
| **Web UI**         | http://localhost:3000          | Main application                                                                 |
| **API Gateway**    | http://localhost:8080          | REST API entry point; `GET /healthz` for health                                  |
| **Swagger docs**   | http://localhost:8080/docs/... | Per-service docs (paths below)                                                   |
| **Mailpit**        | http://localhost:8025          | View captured emails                                                             |
| **RabbitMQ UI**    | http://localhost:15672         | Login with `civiclink` / `123456` (or `RABBITMQ_USER`/`RABBITMQ_PASS` in `.env`) |
| **Service health** | http://localhost:3001/health   | Direct service health endpoints (ports 3001–3006)                                |

Swagger UI paths: `/docs/auth/`, `/docs/issues/`, `/docs/geo/`, `/docs/workflow/`, `/docs/notifications/`, `/docs/analytics/`.

### Demo Credentials & Walkthrough

An administrator account is seeded automatically on first startup:

| Role  | Email                   | Password     |
| ----- | ----------------------- | ------------ |
| Admin | `admin@civiclink.local` | `Admin1234!` |

- **Citizen:** open `/register`, create an account, submit a report from the map (the default service area is **Ethiopia**, centred on Addis Ababa), then track it under **My reports** and view updates under **Notifications**.
- **Admin:** log in to see **All reports**. Use **Assign** to route a report to a department and/or officer; create officer accounts in **Users**; manage **Departments**; view **Analytics**, **Map**, and exports.
- **Officer:** log in with an account created by the admin to see **My queue**, open reports, and update statuses. Resolving or rejecting requires a note.

### Optional: Photo Uploads with Cloudinary

`.env.example` ships placeholder Cloudinary values, so report creation works **without photos**, but attaching a photo returns `Photo storage is unavailable` until real credentials are supplied. To test photo uploads, create a free Cloudinary account and set these in `.env`:

```env
CLOUDINARY_CLOUD_NAME=...
CLOUDINARY_API_KEY=...
CLOUDINARY_API_SECRET=...
CLOUDINARY_UPLOAD_PRESET=...
```

Then rebuild/restart with `docker compose up -d --build`. Never commit `.env` or share your keys.

### Service Area

The default `SERVICE_AREA_BBOX` is `32.9,3.4,48.0,15.0` (longitude/latitude bounds covering Ethiopia). The report map and map view open on Addis Ababa. To change the area, edit `SERVICE_AREA_BBOX` (`minLng,minLat,maxLng,maxLat`) in `.env` and restart geo-service:

```bash
docker compose up -d geo-service
```

If you already had an older `.env` before updating the repository, update that line manually — `git pull` does not touch your ignored `.env`.

---

## Testing & Verification

Install workspace dependencies once at the repository root:

```bash
npm install
```

| Command                         | What it does                                                                 | Requirements                     |
| ------------------------------- | ---------------------------------------------------------------------------- | -------------------------------- |
| `npm test`                      | ESLint + Prettier check, then all workspace unit and API tests with coverage | Node.js 20 + Docker              |
| `npm run test:integration`      | Integration tests (Testcontainers: workflow → notification event flow)       | Node.js 20 + Docker              |
| `npm run test:e2e`              | End-to-end tests through the gateway against the running stack               | Running Compose stack            |
| `npm run verify:standards`      | Checks service health, docs, structured logging, and OpenAPI standards       | Stack running for runtime checks |
| `npm run verify:standards:full` | Full standards verification including dependency checks                      | Node.js 20 + Docker              |
| `npm run seed:load`             | Seeds 10,000 synthetic reports inside the Ethiopia service area              | Running Compose stack            |
| `npm run load:check`            | Measures p95 response time on list endpoints (target ≤ 500 ms)               | Running Compose stack            |

Frontend-only tests and production build:

```bash
cd web-frontend
npm test          # Vitest + React Testing Library + coverage
npm run build     # Vite production build to web-frontend/dist
```

All backend services are expected to keep at least **70% line coverage**, and each exposes `/health`, `/docs` (OpenAPI), structured Pino logs, and correlation IDs.

---

## Configuration

Copy `.env.example` to `.env` for local development; the defaults work out of the box. `.env` is gitignored — keep secrets out of Git. Key settings:

| Variable                                         | Purpose                                                                                      | Default (`.env.example`)                    |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------- | ------------------------------------------- |
| `POSTGRES_USER`, `POSTGRES_PASSWORD`             | PostgreSQL superuser used by the Compose database container                                  | `civiclink` / `changeme`                    |
| `*_DATABASE_URL`, `*_DB_PASSWORD`                | Per-service connection strings and role passwords                                            | `changeme`                                  |
| `RABBITMQ_USER`, `RABBITMQ_PASS`, `RABBITMQ_URL` | RabbitMQ credentials and AMQP URL                                                            | `civiclink` / `123456`                      |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD`                  | Auto-seeded administrator account                                                            | `admin@civiclink.local` / `Admin1234!`      |
| `SERVICE_AREA_BBOX`                              | Valid map bounds (`minLng,minLat,maxLng,maxLat`)                                             | `32.9,3.4,48.0,15.0` (Ethiopia)             |
| `NOMINATIM_BASE_URL`, `NOMINATIM_USER_AGENT`     | Reverse-geocoding endpoint and required User-Agent                                           | OpenStreetMap Nominatim / `CivicLink/1.0`   |
| `SMTP_HOST`, `SMTP_PORT`                         | Notification email delivery (Mailpit in local dev)                                           | `mailpit` / `1025`                          |
| `CLOUDINARY_*`                                   | Cloudinary cloud name, API key, API secret, and upload preset for report photos              | Placeholder values (photo uploads disabled) |
| `VITE_API_BASE_URL`                              | Gateway URL baked into the frontend at build time (Compose build arg)                        | `http://localhost:8080`                     |
| `JWT_PRIVATE_KEY_PATH`, `JWT_PUBLIC_KEY_PATH`    | RSA key paths; generated automatically on first start and persisted in the `jwt-keys` volume | `/app/keys/jwt-*.pem`                       |

See [`.env.example`](.env.example) for the complete annotated list.

---

## Troubleshooting

- **Port already in use** — stop the process using ports `3000`, `8080`, or another copy of the stack with `docker compose down`.
- **A container is not healthy yet** — wait 30–60 seconds, then check `docker compose ps` and `docker compose logs -f <service>`.
- **Docker pull timeout during first build** — retry `docker compose up -d --build`.
- **Photo upload says storage is unavailable** — configure real `CLOUDINARY_*` values in `.env` and rebuild, or submit reports without photos.
- **Coordinates rejected as outside the service area** — points must fall inside `SERVICE_AREA_BBOX` (default Ethiopia). Update `.env` and restart geo-service if you need a different area.
- **Service code changes not reflected** — rebuild the affected image with `docker compose up -d --build <service>`.

---

## License & Course Context

This project was developed as a Software Component Design course deliverable.
