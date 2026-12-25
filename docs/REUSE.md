# Reused Software Components

This document catalogues every reused component in CivicLink, documenting its purpose and integration interface. This fulfills the Software Component Design course requirement for mandatory reuse of existing software (Requirement 29.1).

---

## Infrastructure Components

### Nginx (C1 — API Gateway)

**Purpose:** Single entry point for all HTTP requests; routes traffic to backend services based on URI prefix; adds CORS headers.

**Integration:**

- **Provided interface:** HTTP reverse proxy listening on port 80 (published as 8080:80)
- **Required interface:** Upstream HTTP services at `http://<service>:<port>`
- **Configuration:** `gateway/nginx.conf` with regex-based location blocks

**Technology:** `nginx:alpine` Docker image

**Rationale:** Standard, battle-tested reverse proxy; built-in load balancing and health-check support; minimal resource footprint.

---

### RabbitMQ (C9 — Message Broker)

**Purpose:** Asynchronous event delivery between services via a durable topic exchange (`civiclink.events`).

**Integration:**

- **Provided interface:** AMQP protocol on port 5672; management API on port 15672
- **Required interface:** None
- **Configuration:** `rabbitmq/rabbitmq.conf` loads topology definitions from `rabbitmq/definitions.json`

**Technology:** `rabbitmq:3-management-alpine` Docker image

**Rationale:** Standard AMQP broker; supports durable queues, topic exchanges, dead-letter queues, and publisher confirms; management UI aids debugging.

---

### PostgreSQL with PostGIS (C10 — Database)

**Purpose:** Relational data store; PostGIS extension provides geographic point storage and spatial queries for geo-service.

**Integration:**

- **Provided interface:** PostgreSQL wire protocol on port 5432
- **Required interface:** None
- **Configuration:** `db-init/init.sh` creates six databases and per-service roles; `CREATE EXTENSION postgis` run in `geo_db`

**Technology:** `postgis/postgis:16-3.4-alpine` Docker image

**Rationale:** Mature relational database; PostGIS integrates seamlessly; single Postgres instance with per-service role isolation avoids operational complexity.

---

### Mailpit (C11 — SMTP Catcher)

**Purpose:** Captures outbound email in development; provides web UI for inspection.

**Integration:**

- **Provided interface:** SMTP server on port 1025 (no auth); web UI on port 8025
- **Required interface:** None
- **Configuration:** None required

**Technology:** `axllent/mailpit` Docker image

**Rationale:** Zero-configuration SMTP sink; avoids sending real emails during development; web UI simplifies E2E test verification.

---

## Frontend Libraries

### Leaflet

**Purpose:** Interactive map rendering and marker overlays.

**Integration:**

- Imported via `react-leaflet` wrapper
- OpenStreetMap tile layer: `https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png`
- Used in New Report page (map-click location picker) and Map View page (marker display)

**Technology:** `leaflet` npm package, `react-leaflet` React bindings

**Rationale:** Industry-standard open-source mapping library; broad plugin ecosystem; lightweight compared to Google Maps.

---

### react-leaflet

**Purpose:** React bindings for Leaflet; declarative map component API.

**Integration:**

- `<MapContainer>`, `<TileLayer>`, `<Marker>`, `<Popup>` components used in `NewReportPage.jsx` and `MapViewPage.jsx`
- Event hooks: `useMapEvents` for click-to-place marker

**Technology:** `react-leaflet` npm package (v4)

**Rationale:** Official React integration; hooks-based API aligns with React 18 patterns; avoids imperative DOM manipulation.

---

### OpenStreetMap Tiles

**Purpose:** Base map imagery for Leaflet.

**Integration:**

- Tile server URL: `https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png`
- No API key or authentication required
- Configured in `<TileLayer>` component

**Technology:** Public OpenStreetMap tile service

**Rationale:** Free, open, no sign-up; attribution requirement satisfied via Leaflet's default attribution control.

---

### Nominatim

**Purpose:** Reverse geocoding API; converts lat/lng to human-readable addresses.

**Integration:**

- Called by `geo-service` via HTTP GET: `GET /reverse?lat=…&lon=…&format=jsonv2`
- Rate-limited to 1 req/s via `bottleneck` library
- Results cached in `geocode_cache` table
- User-Agent header: `CivicLink/1.0`

**Technology:** Public Nominatim API (`nominatim.openstreetmap.org`)

**Rationale:** Free reverse-geocoding service; no API key; respects rate limits via caching and throttling.

---

### Recharts

**Purpose:** React charting library for analytics visualisations.

**Integration:**

- Used in `AnalyticsPage.jsx` for bar charts (status distribution) and pie charts (category breakdown)
- Components: `<BarChart>`, `<PieChart>`, `<XAxis>`, `<YAxis>`, `<Tooltip>`, `<Legend>`

**Technology:** `recharts` npm package

**Rationale:** Pure React; composable declarative API; responsive; built-in tooltips and legends; no D3 boilerplate.

---

## Backend Libraries

### Express

**Purpose:** HTTP server framework for all six backend services.

**Integration:**

- Provides `app.use()` middleware chain, `app.get/post/patch/delete()` route handlers
- Request parsing via `express.json()`, `express.urlencoded()`
- Error handling via `libs/service-kit` error middleware

**Technology:** `express` npm package

**Rationale:** Minimal, unopinionated; broad middleware ecosystem; standard choice for Node.js REST APIs.

---

### amqplib

**Purpose:** AMQP 0-9-1 client library for RabbitMQ.

**Integration:**

- Used in `libs/event-contracts` for `consume` and `startRelay`
- Channel creation, queue assertion, message acknowledgement, publisher confirms

**Technology:** `amqplib` npm package

**Rationale:** Official Node.js AMQP library; supports publisher confirms and manual ack; stable, mature.

---

### ajv / ajv-formats

**Purpose:** JSON Schema validation engine.

**Integration:**

- Used in `libs/event-contracts` to validate event envelopes and payloads
- Schemas: `envelope.v1.json`, `user.registered.v1.json`, `report.submitted.v1.json`, etc.
- `ajv-formats` adds `date-time` and `uuid` format validators

**Technology:** `ajv` and `ajv-formats` npm packages

**Rationale:** Fastest JSON Schema validator; supports draft-07; compiled validators cached per schema; extensible.

---

### jwks-rsa

**Purpose:** JWKS client; fetches and caches RS256 public keys from auth-service.

**Integration:**

- Used in `libs/auth-middleware` to retrieve keys for `jsonwebtoken.verify()`
- Cache TTL: 10 minutes
- Called once per service startup and refreshed on cache miss

**Technology:** `jwks-rsa` npm package

**Rationale:** Standard JWKS client; handles caching and key rotation; avoids hardcoding public keys.

---

### jsonwebtoken

**Purpose:** JWT signing and verification.

**Integration:**

- Signing: `auth-service` uses `jwt.sign({ sub, role, departmentId }, privateKey, { algorithm: 'RS256', expiresIn: '1h', keyid })`
- Verification: `libs/auth-middleware` uses `jwt.verify(token, publicKey, { algorithms: ['RS256'] })`

**Technology:** `jsonwebtoken` npm package

**Rationale:** Standard JWT library; supports RS256; algorithm pinning prevents downgrade attacks.

---

### bcryptjs

**Purpose:** Password hashing.

**Integration:**

- Used in `auth-service` for `bcrypt.hash(password, 10)` and `bcrypt.compare(password, hash)`
- Cost factor: 10 (minimum per Requirement 1.8)

**Technology:** `bcryptjs` npm package

**Rationale:** Pure JavaScript bcrypt; no native build dependencies; works on Alpine Linux; identical API to native `bcrypt`.

---

### multer

**Purpose:** Multipart/form-data file upload handling.

**Integration:**

- Used in `issue-service` for `POST /reports` photo upload
- Memory storage: `multer.memoryStorage()`
- File size limit: 5 MB

**Technology:** `multer` npm package

**Rationale:** Standard Express middleware for file uploads; memory storage avoids temp files; size limits built-in.

---

### sharp

**Purpose:** Image processing; EXIF metadata stripping; thumbnail generation.

**Integration:**

- Used in `issue-service` to strip EXIF from uploaded photos and generate 200×200 thumbnails
- Pipeline: `sharp(buffer).rotate().jpeg({ quality: 80 })`

**Technology:** `sharp` npm package

**Rationale:** Fast native image processing; `.rotate()` applies EXIF orientation then strips metadata; widely used, stable.

---

### bottleneck

**Purpose:** Rate limiting for Nominatim API calls.

**Integration:**

- Used in `geo-service` to enforce 1 request/second to Nominatim
- Configuration: `{ minTime: 1000 }`

**Technology:** `bottleneck` npm package

**Rationale:** Simple, robust rate limiter; supports max concurrent requests and minimum time between requests.

---

### nodemailer

**Purpose:** SMTP email client.

**Integration:**

- Used in `notification-service` to send emails via Mailpit
- Transport: `nodemailer.createTransport({ host: 'mailpit', port: 1025, secure: false })`

**Technology:** `nodemailer` npm package

**Rationale:** Standard Node.js email library; supports plain text and HTML; no authentication needed in dev.

---

### pdfkit

**Purpose:** PDF document generation for analytics export.

**Integration:**

- Used in `analytics-service` to render PDF reports
- Writes to response stream: `doc.pipe(res); doc.text('...'); doc.end()`

**Technology:** `pdfkit` npm package

**Rationale:** Pure JavaScript PDF generation; streaming API; supports tables, text formatting.

---

### exceljs

**Purpose:** Excel (XLSX) file generation for analytics export.

**Integration:**

- Used in `analytics-service` to render Excel reports
- API: `new ExcelWorkbook(); worksheet.addRow([...]);`

**Technology:** `exceljs` npm package

**Rationale:** Full Excel spec support; generates valid XLSX files; streaming mode for large datasets.

---

### pino

**Purpose:** Structured JSON logging.

**Integration:**

- Used in `libs/service-kit` to create logger instances: `pino({ level: 'info', base: { service: serviceName } })`
- Logs include `correlationId` and `service` fields

**Technology:** `pino` npm package

**Rationale:** Fastest Node.js logger; JSON output by default; integrates with log aggregators; child loggers for correlation IDs.

---

### zod

**Purpose:** Runtime schema validation and TypeScript type inference.

**Integration:**

- Used in every service for request body validation (alternative to manual validation)
- Example: `z.object({ title: z.string().min(1), latitude: z.number() })`

**Technology:** `zod` npm package

**Rationale:** TypeScript-first; composable schemas; clear error messages; validates and infers types.

---

### swagger-ui-express

**Purpose:** Serves Swagger UI for interactive API documentation.

**Integration:**

- Used in every backend service to mount Swagger UI at `GET /docs`
- Loads OpenAPI spec from `openapi.yaml`: `swaggerUi.setup(yaml.load(fs.readFileSync('./openapi.yaml')))`

**Technology:** `swagger-ui-express` npm package

**Rationale:** Standard Swagger UI; zero configuration; self-hosted; no external service dependency.

---

### pg (node-postgres)

**Purpose:** PostgreSQL client library.

**Integration:**

- Used in every backend service to create connection pools: `new Pool({ connectionString: process.env.DATABASE_URL })`
- Transactions: `await client.query('BEGIN'); await client.query('COMMIT')`

**Technology:** `pg` npm package

**Rationale:** Official Node.js Postgres driver; supports connection pooling, transactions, prepared statements.

---

## Testing Libraries

### Testcontainers

**Purpose:** Programmatically start Docker containers in tests.

**Integration:**

- Used in `libs/service-kit` test utilities: `startPostgres({ postgis = false })` returns a Postgres container and connection pool
- Used in API tests for all services to provision isolated test databases

**Technology:** `testcontainers` npm package (Node.js bindings)

**Rationale:** Real database in tests (not mocks); isolated per test suite; automatic cleanup; works in CI.

---

### fast-check

**Purpose:** Property-based testing (generative testing).

**Integration:**

- Used in every service to implement Property 1–12 tests
- Example: `fc.assert(fc.property(fc.integer(), fc.integer(), (lat, lng) => { ... }), { numRuns: 100 })`

**Technology:** `fast-check` npm package

**Rationale:** Industry-standard PBT library for JavaScript; shrinks failing examples; integrates with Jest.

---

### Jest

**Purpose:** Test runner and assertion framework.

**Integration:**

- Used in all backend services and `libs/` packages
- Configuration: `jest.config.js` per workspace with coverage thresholds
- Run via `npm test` at workspace or root level

**Technology:** `jest` npm package

**Rationale:** Zero-config test runner; built-in mocking; snapshot testing; coverage reports; watch mode.

---

### Supertest

**Purpose:** HTTP assertion library for Express apps.

**Integration:**

- Used in API tests: `request(app).post('/auth/login').send({ email, password }).expect(200)`
- Tests both success and error paths (400, 401, 403, 404, 422, 503)

**Technology:** `supertest` npm package

**Rationale:** Fluent API for HTTP assertions; integrates with Jest; runs against in-memory Express app (no network).

---

### jest-openapi

**Purpose:** OpenAPI contract testing; validates responses against schemas.

**Integration:**

- Used in contract tests: `expect(res).toSatisfyApiSpec()`
- Loads `openapi.yaml` once per test suite

**Technology:** `jest-openapi` npm package

**Rationale:** Automated contract verification; ensures API matches spec; catches drift between code and documentation.

---

### Vitest

**Purpose:** Fast Vite-native test runner for frontend.

**Integration:**

- Used in `web-frontend` for component and integration tests
- Configuration: `vite.config.js` with `test: { environment: 'jsdom' }`

**Technology:** `vitest` npm package

**Rationale:** Native ESM support; instant hot-reload; Vite compatibility; faster than Jest for frontend.

---

## Summary

**Total Reused Components:** 32

| Category       | Count |
| -------------- | ----- |
| Infrastructure | 4     |
| Frontend libs  | 5     |
| Backend libs   | 18    |
| Testing libs   | 5     |

Every component listed above satisfies the course requirement for reuse of existing software. No component was implemented from scratch where an established, maintained alternative existed.
