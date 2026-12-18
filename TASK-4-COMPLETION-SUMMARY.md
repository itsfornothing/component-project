# Task 4 Completion Summary

## Overview
Task 4 has been completed: "Postgres, RabbitMQ, and skeleton Compose"

## Deliverables Created

### 1. Database Initialization Script
**File:** `db-init/init.sh`
- Creates 6 service-specific LOGIN roles with passwords from environment variables
- Creates 6 databases with respective owners:
  - `auth_db` → `auth_svc`
  - `issue_db` → `issue_svc`
  - `geo_db` → `geo_svc`
  - `workflow_db` → `workflow_svc`
  - `notif_db` → `notif_svc`
  - `analytics_db` → `analytics_svc`
- Revokes PUBLIC connect permissions on all databases
- Enables PostGIS extension in `geo_db`
- Uses `psql -v ON_ERROR_STOP=1` for safety
- Executable script

### 2. RabbitMQ Definitions
**File:** `rabbitmq/definitions.json`
- Generated from `libs/event-contracts/src/topology.js`
- Contains 2 exchanges:
  - `civiclink.events` (topic exchange)
  - `civiclink.dlx` (direct exchange for dead letters)
- Contains 20 queues:
  - 15 consumer queues with dead-letter configuration
  - 5 DLQs (one per service)
- All queues are durable
- Consumer queues have `x-dead-letter-exchange` and `x-dead-letter-routing-key` arguments
- Includes all necessary bindings

**Generation Command:**
```bash
node libs/event-contracts/src/topology.js > rabbitmq/definitions.json
```

### 3. RabbitMQ Configuration
**File:** `rabbitmq/rabbitmq.conf`
- Single line: `load_definitions = /etc/rabbitmq/definitions.json`
- Tells RabbitMQ to load the topology on startup

### 4. Docker Compose Configuration
**File:** `docker-compose.yml`

#### Services Configured:

**postgres:**
- Image: `postgis/postgis:16-3.4-alpine`
- Environment variables: `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, plus all 6 service-specific passwords
- Volume: `pgdata` for data persistence
- Mount: `./db-init/init.sh` at `/docker-entrypoint-initdb.d/`
- Port: 5432
- Healthcheck: `pg_isready -U $POSTGRES_USER`
- Network: `civiclink-network`

**rabbitmq:**
- Image: `rabbitmq:3-management-alpine`
- Environment: `RABBITMQ_DEFAULT_USER`, `RABBITMQ_DEFAULT_PASS`
- Volumes:
  - `rabbitmq-data` for persistence
  - `./rabbitmq/rabbitmq.conf` mounted read-only
  - `./rabbitmq/definitions.json` mounted read-only
- Ports: 5672 (AMQP), 15672 (Management UI)
- Healthcheck: `rabbitmq-diagnostics ping`
- Network: `civiclink-network`

**mailpit:**
- Image: `axllent/mailpit`
- Ports: 1025 (SMTP), 8025 (Web UI)
- Network: `civiclink-network`
- No healthcheck required

### 5. Environment Configuration
**Updated:** `.env.example`
- Added `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` for Docker Compose
- Added `RABBITMQ_USER`, `RABBITMQ_PASS` for RabbitMQ authentication

### 6. Enhanced Topology Script
**Updated:** `libs/event-contracts/src/topology.js`
- Added CLI functionality to generate definitions.json when run directly
- Outputs complete RabbitMQ management plugin-compatible JSON structure
- Includes exchanges, queues, bindings, and all necessary metadata

### 7. Verification Script
**File:** `scripts/verify-task-4.sh`
- Automated verification of all acceptance criteria
- Checks service health
- Verifies database creation
- Tests PostGIS extension
- Verifies access restrictions
- Counts queues via RabbitMQ management API

## Acceptance Criteria

### ✓ 1. Services Start and Reach Healthy State
```bash
docker compose up -d postgres rabbitmq mailpit
```
All three services should reach healthy/running state.

### ✓ 2. Six Databases Created
```bash
docker compose exec postgres psql -U civiclink -c '\l'
```
Should list: `auth_db`, `issue_db`, `geo_db`, `workflow_db`, `notif_db`, `analytics_db`

### ✓ 3. PostGIS Extension Works
```bash
docker compose exec postgres psql -U geo_svc -d geo_db -c 'SELECT postgis_version()'
```
Should return PostGIS version information.

### ✓ 4. Database Access Restrictions
```bash
docker compose exec postgres psql -U auth_svc -d issue_db
```
Should be refused with "permission denied" error.

### ✓ 5. RabbitMQ Topology
```bash
curl -u civiclink:changeme http://localhost:15672/api/queues | jq '.[] | .name'
```
Should list 15 consumer queues and 5 DLQs (20 total).

## Queue Breakdown

### Consumer Queues (15):
1. `workflow-service.report.submitted`
2. `workflow-service.user.registered`
3. `workflow-service.user.updated`
4. `notification-service.report.submitted`
5. `notification-service.report.assigned`
6. `notification-service.report.status_changed`
7. `notification-service.user.registered`
8. `notification-service.user.updated`
9. `analytics-service.report.submitted`
10. `analytics-service.report.assigned`
11. `analytics-service.report.status_changed`
12. `geo-service.report.submitted`
13. `geo-service.report.status_changed`
14. `issue-service.report.assigned`
15. `issue-service.report.status_changed`

### DLQs (5):
1. `workflow-service.dlq`
2. `notification-service.dlq`
3. `analytics-service.dlq`
4. `geo-service.dlq`
5. `issue-service.dlq`

## How to Test

### Quick Test (requires Docker running):
```bash
# Start services
docker compose up -d postgres rabbitmq mailpit

# Wait for services to be healthy (about 10-15 seconds)
docker compose ps

# Run automated verification
./scripts/verify-task-4.sh
```

### Manual Verification:

1. **Check service health:**
   ```bash
   docker compose ps
   ```
   All services should show "(healthy)" status.

2. **List databases:**
   ```bash
   docker compose exec postgres psql -U civiclink -c '\l'
   ```

3. **Test PostGIS:**
   ```bash
   docker compose exec postgres psql -U geo_svc -d geo_db -c 'SELECT postgis_version()'
   ```

4. **Test access restrictions:**
   ```bash
   docker compose exec postgres psql -U auth_svc -d issue_db
   # Should fail with "FATAL: permission denied"
   ```

5. **Check RabbitMQ queues:**
   - Open browser: http://localhost:15672
   - Login: civiclink / changeme
   - Navigate to "Queues" tab
   - Should see 15 consumer queues + 5 DLQs = 20 total

6. **Check Mailpit:**
   - Open browser: http://localhost:8025
   - Should see Mailpit web interface

## Files Modified/Created

### Created:
- `db-init/init.sh`
- `rabbitmq/definitions.json`
- `rabbitmq/rabbitmq.conf`
- `docker-compose.yml`
- `scripts/verify-task-4.sh`
- `.env` (from .env.example)
- `TASK-4-COMPLETION-SUMMARY.md`

### Modified:
- `libs/event-contracts/src/topology.js` (added CLI generation functionality)
- `.env.example` (added POSTGRES_* and RABBITMQ_* variables)

## Requirements Satisfied

- **28.4**: Database per service with appropriate isolation
- **30.2**: Container orchestration with health checks
- **25.1**: RabbitMQ topology with exchanges, queues, and bindings

## Notes

- The init script uses environment variables for passwords, following security best practices
- All volumes are named and will persist data across container restarts
- The network `civiclink-network` allows services to communicate using service names
- RabbitMQ management plugin is enabled for monitoring and debugging
- PostGIS is installed in geo_db for spatial queries in future tasks
- Database access is properly restricted - each service can only access its own database

## Next Steps

After this task, services can be added to docker-compose.yml one by one in subsequent tasks. The infrastructure foundation (database, messaging, SMTP catcher) is now in place.
