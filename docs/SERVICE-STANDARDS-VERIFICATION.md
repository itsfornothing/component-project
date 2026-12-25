# Service Standards Verification Report

## Overview

This document verifies that all six backend services in the CivicLink system meet the cross-cutting requirements for observability, documentation, and health checks as specified in Requirements 30.6, 30.4, and 26.1-26.3.

## Requirements

### Requirement 30.6: Correlation IDs in Logs

All services must emit JSON structured logs with correlation IDs to enable distributed tracing across service boundaries.

### Requirement 30.4: Health Checks

All services must expose a `GET /health` endpoint returning `{ status: 'ok' }` for Docker healthchecks and orchestrator liveness probes.

### Requirement 26.1-26.3: OpenAPI Documentation

All services must document their APIs using OpenAPI 3.0 and provide interactive Swagger UI for developers.

## Services Verified

The following six backend services were verified:

1. **auth-service** (port 3001) - Authentication and user management
2. **issue-service** (port 3002) - Report CRUD and photo management
3. **geo-service** (port 3003) - Coordinate validation and spatial queries
4. **workflow-service** (port 3004) - Departments, assignments, and status state machine
5. **notification-service** (port 3005) - Event-driven notifications and email delivery
6. **analytics-service** (port 3006) - Event-fed read model and exports

## Verification Results

### ✅ 1. OpenAPI Documentation (openapi.yaml)

All six services have an `openapi.yaml` file in their root directory:

- ✓ `services/auth-service/openapi.yaml` - Documents 7 endpoints
- ✓ `services/issue-service/openapi.yaml` - Documents 5 endpoints
- ✓ `services/geo-service/openapi.yaml` - Documents 5 endpoints
- ✓ `services/workflow-service/openapi.yaml` - Documents 8 endpoints
- ✓ `services/notification-service/openapi.yaml` - Documents 3 endpoints
- ✓ `services/analytics-service/openapi.yaml` - Documents 3 endpoints

Each `openapi.yaml` file:

- Is valid OpenAPI 3.0 format (validated with YAML parser)
- Includes `info`, `paths`, and `components` sections
- Documents request/response schemas
- Includes authentication schemes (Bearer JWT)
- Documents the `/health` endpoint

### ✅ 2. Swagger UI at /docs

All six services mount Swagger UI at `GET /docs` using `swagger-ui-express`:

```javascript
const swaggerUi = require('swagger-ui-express');
const YAML = require('yaml');

const openapiPath = path.join(__dirname, '../openapi.yaml');
const openapiYaml = fs.readFileSync(openapiPath, 'utf8');
const openapiDoc = YAML.parse(openapiYaml);
app.use('/docs', swaggerUi.serve, swaggerUi.setup(openapiDoc));
```

**Gateway routing**: Each service's Swagger UI is accessible via `/docs/<service>/` through the API gateway (e.g., `/docs/auth/`, `/docs/issue/`), which the gateway rewrites to `/docs` on the upstream service.

### ✅ 3. JSON Structured Logging with Pino

All six services use the `logger(serviceName)` factory from `libs/service-kit`:

```javascript
const { logger } = require('@civic-link/service-kit');
const log = logger('auth-service');
```

The logger configuration:

- Uses `pino` for JSON structured logging
- Includes `service` field in every log line
- Includes `correlationId` from AsyncLocalStorage when present
- Uses ISO timestamp format
- Emits to stdout for Docker log collection

Example log output:

```json
{
  "level": 30,
  "time": "2024-12-20T12:51:48.665Z",
  "service": "auth-service",
  "correlationId": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
  "method": "GET",
  "path": "/auth/me",
  "msg": "Request received"
}
```

### ✅ 4. Correlation ID Middleware

All six services use the `correlationId()` middleware from `libs/service-kit`:

```javascript
const { correlationId } = require('@civic-link/service-kit');
app.use(correlationId());
```

The middleware:

- Reads `X-Correlation-ID` from incoming requests
- Generates a new UUID v4 if the header is missing
- Stores the ID in AsyncLocalStorage for logger and httpClient
- Sets `X-Correlation-ID` on the response
- Provides `req.correlationId` for route handlers

**Outbound propagation**: The `httpClient` from service-kit automatically forwards `X-Correlation-ID` from AsyncLocalStorage to service-to-service calls, enabling end-to-end tracing.

### ✅ 5. GET /health Endpoint

All six services use the `healthRouter()` from `libs/service-kit`:

```javascript
const { healthRouter } = require('@civic-link/service-kit');
app.use(healthRouter());
```

The health router:

- Mounts `GET /health` endpoint
- Returns `{ status: 'ok' }` with HTTP 200
- Requires no authentication
- Used by Docker HEALTHCHECK directives

Example Docker healthcheck:

```dockerfile
HEALTHCHECK CMD wget -qO- http://localhost:3001/health || exit 1
```

## Implementation Consistency

All services follow the same pattern in `src/app.js`:

```javascript
const {
  logger,
  correlationId,
  errorHandler,
  notFound,
  healthRouter,
} = require('@civic-link/service-kit');

function createApp(deps) {
  const app = express();
  const log = logger('service-name');

  // Middleware
  app.use(correlationId());
  app.use(express.json());

  // Request logging
  app.use((req, res, next) => {
    req.log = log;
    log.info({ method: req.method, path: req.path }, 'Request received');
    next();
  });

  // Health check
  app.use(healthRouter());

  // Service-specific routes
  // ...

  // Swagger UI
  const openapiPath = path.join(__dirname, '../openapi.yaml');
  if (fs.existsSync(openapiPath)) {
    const openapiYaml = fs.readFileSync(openapiPath, 'utf8');
    const openapiDoc = YAML.parse(openapiYaml);
    app.use('/docs', swaggerUi.serve, swaggerUi.setup(openapiDoc));
  }

  // Error handling
  app.use(notFound());
  app.use(errorHandler());

  return app;
}
```

## Verification Scripts

Three verification scripts are provided:

### 1. Static Verification (`scripts/verify-service-standards.js`)

Checks for the presence of required files and code patterns:

- Verifies `openapi.yaml` exists
- Verifies Swagger UI is mounted at `/docs`
- Verifies logger is imported and used
- Verifies correlationId middleware is used
- Verifies healthRouter is used

**Run:** `node scripts/verify-service-standards.js`

### 2. Dependency and Schema Validation (`scripts/test-service-standards.sh`)

Validates that:

- All services have required npm dependencies
- All `openapi.yaml` files are valid YAML
- All OpenAPI documents have required fields
- All OpenAPI documents include the `/health` endpoint
- `libs/service-kit` exports all required functions

**Run:** `bash scripts/test-service-standards.sh`

### 3. Runtime Verification (`scripts/runtime-verification.js`)

Tests the actual runtime behavior:

- `GET /health` returns `{ status: 'ok' }`
- `correlationId()` generates or echoes `X-Correlation-ID`
- `logger()` creates a pino instance with required methods

**Run:** `node scripts/runtime-verification.js`

## Benefits of Standardization

The consistent use of `libs/service-kit` provides:

1. **Reduced Code Duplication**: Each service uses the same battle-tested implementations instead of reimplementing logging, error handling, and health checks.

2. **Consistent Observability**: Correlation IDs flow through all services automatically, making it easy to trace requests across the distributed system.

3. **Developer Experience**: Swagger UI at `/docs` provides immediate interactive API exploration without needing external tools.

4. **Operational Simplicity**: Docker healthchecks use the same `/health` endpoint pattern across all services.

5. **Testing Efficiency**: Contract tests using `jest-openapi` can validate that implementations match their OpenAPI specs.

6. **Maintainability**: Changes to logging format, error handling, or health check behavior can be made once in `libs/service-kit` and propagated to all services.

## Related Documentation

- **Design Document**: `design.md` - Architecture overview and component inventory
- **Requirements**: `requirements.md` - Requirements 30.6, 30.4, 26.1-26.3
- **Decisions**: `docs/DECISIONS.md` - ADR-020 on cross-cutting service standards
- **Service Kit**: `libs/service-kit/README.md` - API documentation for the shared library

## Conclusion

✅ **All six backend services meet the required standards for observability, documentation, and health checks.**

Every service:

- Has an `openapi.yaml` file documenting all endpoints
- Mounts Swagger UI at `GET /docs`
- Uses JSON structured logging via pino with correlation IDs
- Exposes `GET /health` returning `{ status: 'ok' }`
- Follows consistent patterns from `libs/service-kit`

The verification scripts can be run at any time to ensure ongoing compliance with these standards.
