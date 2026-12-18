# Task 4: Infrastructure Setup - Detailed Documentation

## Overview
This document provides technical details about the infrastructure setup completed in Task 4.

## 1. Database Architecture

### PostgreSQL with PostGIS
- **Image:** `postgis/postgis:16-3.4-alpine`
- **Purpose:** Provides spatial database capabilities needed for the geo-service
- **Version:** PostgreSQL 16 with PostGIS 3.4

### Database Isolation Strategy
Each microservice has:
1. **Dedicated database** - Prevents schema conflicts
2. **Dedicated user** - Enforces access boundaries
3. **Revoked public access** - Additional security layer

### Service-to-Database Mapping
```
auth-service      → auth_db      (owner: auth_svc)
issue-service     → issue_db     (owner: issue_svc)
geo-service       → geo_db       (owner: geo_svc)
workflow-service  → workflow_db  (owner: workflow_svc)
notification-svc  → notif_db     (owner: notif_svc)
analytics-service → analytics_db (owner: analytics_svc)
```

### Security Features
- Each service user can only access their own database
- `REVOKE CONNECT ON DATABASE ... FROM PUBLIC` prevents unauthorized connections
- Password-based authentication via environment variables
- No shared database superuser access for services

### Init Script Details
The `db-init/init.sh` script:
1. Uses `ON_ERROR_STOP=1` to fail fast on any error
2. Runs as the PostgreSQL superuser during container initialization
3. Creates roles with LOGIN privilege (not just ROLE)
4. Sets database ownership to corresponding service user
5. Enables PostGIS extension only in geo_db (where needed)

## 2. Message Queue Architecture

### RabbitMQ Setup
- **Image:** `rabbitmq:3-management-alpine`
- **Management UI:** Enabled on port 15672
- **AMQP Port:** 5672

### Exchange Design

#### civiclink.events (Topic Exchange)
- **Type:** Topic exchange
- **Purpose:** Publish domain events
- **Routing:** Based on event type (e.g., `report.submitted`, `user.registered`)
- **Durability:** Durable (survives broker restart)

#### civiclink.dlx (Direct Exchange)
- **Type:** Direct exchange
- **Purpose:** Dead letter exchange for failed messages
- **Routing:** Per-service DLQ routing keys
- **Durability:** Durable

### Queue Configuration

#### Consumer Queues (15 total)
Each queue:
- Is durable (persists through restarts)
- Has dead-letter routing configured
- Points to service-specific DLQ
- Binds to `civiclink.events` with specific routing key

**Distribution by service:**
- workflow-service: 3 queues (report.submitted, user.registered, user.updated)
- notification-service: 5 queues (all event types it consumes)
- analytics-service: 3 queues (all report events)
- geo-service: 2 queues (report.submitted, report.status_changed)
- issue-service: 2 queues (report.assigned, report.status_changed)

#### Dead Letter Queues (5 total)
One DLQ per service:
- `workflow-service.dlq`
- `notification-service.dlq`
- `analytics-service.dlq`
- `geo-service.dlq`
- `issue-service.dlq`

### Message Failure Handling
1. Consumer fails to process message
2. Message is nacked/rejected
3. If retry count < 3: republish with delay (via consume.js retry logic)
4. If retry count = 3: route to DLQ via dead-letter exchange
5. DLQ messages can be manually inspected and requeued

### Topology Generation
The topology is generated from code (`libs/event-contracts/src/topology.js`) rather than manually written. Benefits:
- Single source of truth
- Prevents drift between code and infrastructure
- Easy to regenerate when topology changes
- Version controlled with the codebase

## 3. Email Testing Infrastructure

### Mailpit
- **Image:** `axllent/mailpit`
- **Purpose:** SMTP email catcher for development
- **SMTP Port:** 1025 (services send here)
- **Web UI:** 8025 (view caught emails)

### Features
- Captures all outgoing emails
- No emails actually sent to external addresses
- Web interface for viewing/inspecting emails
- Perfect for testing notification service
- No authentication required (dev only)

## 4. Docker Compose Configuration

### Network Architecture
- **Network:** `civiclink-network` (bridge driver)
- **Service Discovery:** Services can reach each other by service name
- **Isolation:** Isolated from host network (except exposed ports)

### Volume Strategy
- **pgdata:** PostgreSQL data persistence
- **rabbitmq-data:** RabbitMQ message/metadata persistence
- Volumes survive `docker compose down`
- Use `docker compose down -v` to clean volumes

### Health Checks

#### Postgres
```yaml
test: ["CMD-SHELL", "pg_isready -U $POSTGRES_USER"]
interval: 5s
timeout: 5s
retries: 5
```
- Uses `pg_isready` utility
- Fast and lightweight
- Checks if postgres is accepting connections

#### RabbitMQ
```yaml
test: ["CMD-SHELL", "rabbitmq-diagnostics ping"]
interval: 10s
timeout: 5s
retries: 5
```
- Uses built-in diagnostics
- Longer interval (RabbitMQ is slower to start)
- Checks if the broker is fully initialized

### Environment Variables
All sensitive configuration via environment:
- Database passwords
- RabbitMQ credentials
- Service ports
- URLs for inter-service communication

Default values provided for development convenience.

## 5. File Structure

```
component-proj/
├── db-init/
│   └── init.sh                 # Database initialization script
├── rabbitmq/
│   ├── definitions.json        # Generated topology
│   └── rabbitmq.conf          # RabbitMQ configuration
├── scripts/
│   └── verify-task-4.sh       # Acceptance criteria verification
├── docker-compose.yml          # Orchestration configuration
└── .env                        # Environment variables (gitignored)
```

## 6. Testing Strategy

### Acceptance Criteria Verification
The verification script (`scripts/verify-task-4.sh`) checks:

1. **Service Health**
   - All containers running
   - Health checks passing
   
2. **Database Creation**
   - All 6 databases exist
   - Correct ownership
   
3. **PostGIS Extension**
   - Extension installed in geo_db
   - Can query PostGIS version
   
4. **Access Control**
   - Cross-database access denied
   - Service users isolated
   
5. **Queue Topology**
   - 15 consumer queues present
   - 5 DLQs present
   - Correct bindings via management API

### Manual Testing
RabbitMQ Management UI provides:
- Visual queue inspection
- Binding verification
- Message publishing (for testing consumers)
- Performance metrics

## 7. Design Decisions

### Why PostGIS?
- geo-service requires spatial queries (`ST_DWithin`, `ST_MakeEnvelope`)
- Native spatial indexing (GIST)
- Better than application-level coordinate calculations

### Why Topic Exchange?
- Flexible routing based on event type
- Multiple consumers can subscribe to same event
- Easy to add new consumers without publisher changes

### Why Dead Letter Queues?
- Poison messages don't block the queue
- Failed messages preserved for investigation
- Manual retry/requeue capability
- Separates persistent failures from transient ones

### Why Separate Databases?
- **Deployment independence** - Each service can be deployed/scaled separately
- **Schema evolution** - No coordination needed for migrations
- **Failure isolation** - Database issue in one service doesn't affect others
- **Security** - Service compromise doesn't expose all data

### Why Management Plugin?
- **Visibility** - See queue depths, message rates
- **Debugging** - Inspect messages, bindings
- **Administration** - Purge queues, delete queues
- **Monitoring** - Export metrics for observability

## 8. Production Considerations

### Not Yet Addressed (Future Tasks)
- SSL/TLS for RabbitMQ connections
- Connection pooling configuration
- Backup/restore procedures
- Resource limits (memory, CPU)
- Log aggregation
- Metrics/monitoring setup
- Secrets management (vault, etc.)

### Current State
This task provides:
- Working development environment
- Foundation for all services
- Verified infrastructure
- Automated testing
- Documentation

Ready for service implementation in subsequent tasks!

## 9. Troubleshooting Guide

### Common Issues

**Services won't start:**
- Check Docker Desktop is running
- Verify .env file exists
- Check port conflicts (5432, 5672, 15672, 1025, 8025)

**Init script fails:**
- Check environment variables are set
- Look at postgres logs: `docker compose logs postgres`
- Verify script is executable: `ls -l db-init/init.sh`

**Queues not created:**
- Check definitions.json is mounted correctly
- Look at rabbitmq logs: `docker compose logs rabbitmq`
- Verify rabbitmq.conf syntax

**Health checks failing:**
- Increase timeout/retries in docker-compose.yml
- Check resource availability (CPU, memory)
- Look at service logs

### Useful Commands

```bash
# View all container logs
docker compose logs -f

# Restart a specific service
docker compose restart postgres

# Rebuild and restart
docker compose up -d --build

# Clean slate restart
docker compose down -v && docker compose up -d

# Check resource usage
docker stats

# Access postgres CLI
docker compose exec postgres psql -U civiclink

# Access RabbitMQ CLI
docker compose exec rabbitmq rabbitmqctl status
```

## 10. Next Steps

With infrastructure in place, subsequent tasks will:
1. Build auth-service (JWT generation, JWKS)
2. Add other microservices
3. Implement event publishing/consuming
4. Add API gateway
5. Build web frontend

Each service will be added to docker-compose.yml incrementally, building on this foundation.
