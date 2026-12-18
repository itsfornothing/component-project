# CivicLink

CivicLink is a microservice-based citizen issue reporting and public service management system. Citizens report local problems (damaged roads, water interruptions, uncollected waste, broken streetlights, blocked drainage) with a description, category, photo, and map location. Administrators assign reports to departments and officers. Officers progress and resolve reports. All parties receive in-app and email notifications throughout the lifecycle.

The system is composed of eleven independently containerised components: six custom microservices, a React frontend, an Nginx API gateway, PostgreSQL (PostGIS), RabbitMQ, and Mailpit.

---

## Prerequisites

- [Docker](https://docs.docker.com/get-docker/) (with Compose v2)
- [Node.js 20](https://nodejs.org/) (for running tests locally)

---

## Setup

```bash
# 1. Copy the example environment file and edit passwords if desired
cp .env.example .env

# 2. Build and start the full stack
docker compose up --build
```

The system is ready when all containers report healthy. The frontend is available at [http://localhost:3000](http://localhost:3000) and the API gateway at [http://localhost:8080](http://localhost:8080).

---

## Demo Credentials

| Role  | Email                 | Password   |
| ----- | --------------------- | ---------- |
| Admin | admin@civiclink.local | Admin1234! |

The admin account is seeded automatically on first startup. Citizen and officer accounts can be registered or created through the UI.

---

## Running Tests

Install workspace dependencies first:

```bash
npm install
```

| Command                    | What it runs                                                       |
| -------------------------- | ------------------------------------------------------------------ |
| `npm test`                 | ESLint + Prettier check, then all unit and API tests with coverage |
| `npm run test:integration` | Integration tests (Testcontainers — requires Docker)               |
| `npm run test:e2e`         | End-to-end tests against a running Compose stack                   |
| `npm run seed:load`        | Seeds 10,000 reports into the running stack                        |
| `npm run load:check`       | Measures p95 response time on list endpoints (target ≤ 500 ms)     |

> `test:integration` and `test:e2e` require Docker to be running.  
> `test:e2e` requires a fully started Compose stack (`docker compose up --build`).

---

## Environment Variable Reference

| Group             | Variables                                                         | Description                                                                        |
| ----------------- | ----------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| **Database URLs** | `AUTH_DATABASE_URL`, `ISSUE_DATABASE_URL`, etc.                   | Per-service Postgres connection strings. Each service uses its own dedicated role. |
| **Service ports** | `AUTH_PORT=3001` … `ANALYTICS_PORT=3006`                          | Internal container ports for each backend service.                                 |
| **DB passwords**  | `AUTH_DB_PASSWORD`, `ISSUE_DB_PASSWORD`, etc.                     | Passwords used by the DB init script to create per-service Postgres roles.         |
| **RabbitMQ**      | `RABBITMQ_URL`                                                    | AMQP connection string for the message broker.                                     |
| **Auth / JWT**    | `AUTH_JWKS_URL`, `JWT_PRIVATE_KEY_PATH`, `JWT_PUBLIC_KEY_PATH`    | JWKS endpoint and paths for the RSA-2048 key pair used to sign/verify JWTs.        |
| **Admin seed**    | `ADMIN_EMAIL`, `ADMIN_PASSWORD`                                   | Credentials for the automatically-seeded administrator account.                    |
| **Inter-service** | `GEO_SERVICE_URL`, `ISSUE_SERVICE_URL`                            | Base URLs used by services that make synchronous calls to each other.              |
| **SMTP**          | `SMTP_HOST`, `SMTP_PORT`                                          | Mailpit SMTP endpoint for outbound email (dev only).                               |
| **Geo**           | `SERVICE_AREA_BBOX`, `NOMINATIM_BASE_URL`, `NOMINATIM_USER_AGENT` | Coordinate bounding box and Nominatim API settings for the geo service.            |
| **Frontend**      | `VITE_API_BASE_URL`                                               | API gateway URL baked into the frontend bundle at build time (Docker build arg).   |

---

## Swagger UI

Each backend service exposes interactive API documentation:

| Service              | URL                                       |
| -------------------- | ----------------------------------------- |
| auth-service         | http://localhost:8080/docs/auth/          |
| issue-service        | http://localhost:8080/docs/reports/       |
| geo-service          | http://localhost:8080/docs/geo/           |
| workflow-service     | http://localhost:8080/docs/workflow/      |
| notification-service | http://localhost:8080/docs/notifications/ |
| analytics-service    | http://localhost:8080/docs/analytics/     |

---

## Architecture Overview

```
web-frontend (:3000)
      │
      ▼
api-gateway (:8080, Nginx)
      │
      ├── auth-service      (:3001)
      ├── issue-service     (:3002)
      ├── geo-service       (:3003)
      ├── workflow-service  (:3004)
      ├── notification-svc  (:3005)
      └── analytics-service (:3006)

All backend services communicate asynchronously via RabbitMQ (topic exchange: civiclink.events).
Each service owns its own PostgreSQL database (geo_db uses PostGIS).
Outbound email is caught by Mailpit in development.
```

For detailed architecture documentation see `docs/DECISIONS.md` and the diagrams in `docs/diagrams/`.
