# Auth Service

Authentication and user management microservice for CivicLink.

## Features

- **RSA-2048 Key Pair Generation**: Automatically generates JWT signing keys on first startup
- **Admin User Seeding**: Idempotently seeds an admin user from environment variables
- **Idempotent Operations**: Key generation and admin seeding can be safely run multiple times
- **Database Migrations**: Automatic schema setup on startup
- **Event Publishing**: Publishes `user.registered` and `user.updated` events via outbox pattern

## Directory Structure

```
services/auth-service/
├── src/
│   ├── config/           # Configuration loading
│   ├── controllers/      # Request handlers (task 6)
│   ├── services/         # Business logic (key mgmt, admin seed)
│   ├── repositories/     # Data access layer (task 6)
│   ├── routes/           # Express routes (task 6)
│   ├── events/           # Event publishers (task 6)
│   ├── migrations/       # SQL migration files
│   │   └── 001_init.sql  # Users table + outbox table
│   ├── app.js            # Express app factory (testability pattern)
│   └── server.js         # Server startup
├── __tests__/            # Unit tests
│   └── auth.service.test.js
├── Dockerfile            # Multi-stage Docker build
├── package.json
└── verify-idempotency.js # Standalone verification script
```

## Environment Variables

Required:
- `AUTH_DATABASE_URL` - PostgreSQL connection string
- `AUTH_PORT` - Service port (default: 3001)
- `RABBITMQ_URL` - RabbitMQ connection string
- `JWT_PRIVATE_KEY_PATH` - Path to store private key PEM
- `JWT_PUBLIC_KEY_PATH` - Path to store public key PEM
- `AUTH_JWKS_URL` - JWKS endpoint URL for other services
- `ADMIN_EMAIL` - Admin user email for seeding
- `ADMIN_PASSWORD` - Admin user password for seeding

## Key Management

The service ensures an RSA-2048 key pair exists at startup:

1. Check if private and public key files exist
2. If not, generate a new key pair using `crypto.generateKeyPairSync`
3. Write PEM files to the configured paths
4. Derive `kid` (key ID) from SHA-256 thumbprint of public key DER
5. If keys exist, derive `kid` from existing public key

**Idempotency**: Running multiple times with existing keys reuses them without regeneration.

## Admin Seeding

After key management, the service seeds an admin user:

1. Query for any existing admin user
2. If none found, hash the `ADMIN_PASSWORD` with bcrypt (cost factor 10)
3. Insert admin user with `ADMIN_EMAIL` and hashed password
4. If admin exists, skip insertion

**Idempotency**: Multiple runs never create duplicate admin users.

## Database Schema

### Users Table
```sql
CREATE TABLE users (
  user_id UUID PRIMARY KEY,
  email VARCHAR(255) NOT NULL UNIQUE,
  full_name VARCHAR(255) NOT NULL,
  password_hash TEXT NOT NULL,
  role VARCHAR(50) NOT NULL CHECK (role IN ('citizen', 'officer', 'admin')),
  department_id UUID,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

### Outbox Table
```sql
CREATE TABLE outbox (
  id BIGSERIAL PRIMARY KEY,
  routing_key TEXT NOT NULL,
  payload JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  sent_at TIMESTAMPTZ
);
```

## Docker Build

Build from repository root (context includes `libs/`):

```bash
docker build -f services/auth-service/Dockerfile -t auth-service .
```

The Dockerfile:
1. Stage 1: Installs workspace dependencies and service source
2. Stage 2: Copies node_modules and source, creates `/app/keys` directory
3. Runs as `node` user for security
4. Health check on `GET /health`

## Docker Compose

```yaml
auth-service:
  build:
    context: .
    dockerfile: services/auth-service/Dockerfile
  environment:
    # Service-specific environment variables
  volumes:
    - jwt-keys:/app/keys  # Persist keys across restarts
  depends_on:
    postgres:
      condition: service_healthy
    rabbitmq:
      condition: service_healthy
```

## Testing

### Unit Tests
```bash
npm test
```

Tests cover:
- Key pair generation (RSA-2048, valid PEM format)
- Key pair idempotency (no regeneration on second call)
- Kid derivation consistency
- Admin seeding (insert when none exists)
- Admin seeding idempotency (no insert when admin exists)
- Password hashing (bcrypt cost factor 10)

### Verification Script
```bash
node verify-idempotency.js
```

Standalone script that verifies key generation and admin seeding without test infrastructure.

## Implementation Status

✅ Task 5 Complete:
- [x] Standard directory layout
- [x] package.json with all dependencies
- [x] Config loader with required env var validation
- [x] 001_init.sql migration (users + outbox tables)
- [x] Key management with idempotent generation
- [x] Admin seeding with idempotent insertion
- [x] Multi-stage Dockerfile
- [x] Docker Compose configuration
- [x] Unit tests for idempotency
- [x] Health check endpoint

⏳ Task 6 Next:
- [ ] Auth routes (register, login, JWKS, me)
- [ ] User management routes (admin CRUD)
- [ ] Controllers and repositories
- [ ] Event publishers
- [ ] OpenAPI documentation
