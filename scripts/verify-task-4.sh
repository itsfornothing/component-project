#!/bin/bash
# Verification script for Task 4: Postgres, RabbitMQ, and skeleton Compose
# This script verifies all acceptance criteria for task 4

set -e

echo "============================================"
echo "Task 4 Verification Script"
echo "============================================"
echo ""

# Colors for output
GREEN='\033[0;32m'
RED='\033[0;31m'
NC='\033[0m' # No Color

pass() {
    echo -e "${GREEN}✓ PASS${NC}: $1"
}

fail() {
    echo -e "${RED}✗ FAIL${NC}: $1"
    exit 1
}

echo "1. Checking if services are healthy..."
if docker compose ps | grep -q "postgres.*healthy"; then
    pass "Postgres is healthy"
else
    fail "Postgres is not healthy"
fi

if docker compose ps | grep -q "rabbitmq.*healthy"; then
    pass "RabbitMQ is healthy"
else
    fail "RabbitMQ is not healthy"
fi

if docker compose ps | grep -q "mailpit"; then
    pass "Mailpit is running"
else
    fail "Mailpit is not running"
fi

echo ""
echo "2. Checking database list..."
DB_LIST=$(docker compose exec -T postgres psql -U civiclink -c '\l' | grep -E '(auth_db|issue_db|geo_db|workflow_db|notif_db|analytics_db)')
if echo "$DB_LIST" | grep -q "auth_db" && \
   echo "$DB_LIST" | grep -q "issue_db" && \
   echo "$DB_LIST" | grep -q "geo_db" && \
   echo "$DB_LIST" | grep -q "workflow_db" && \
   echo "$DB_LIST" | grep -q "notif_db" && \
   echo "$DB_LIST" | grep -q "analytics_db"; then
    pass "All six databases exist"
else
    fail "Not all databases exist"
fi

echo ""
echo "3. Checking PostGIS extension in geo_db..."
if docker compose exec -T postgres psql -U geo_svc -d geo_db -c 'SELECT postgis_version()' | grep -q "POSTGIS"; then
    pass "PostGIS extension is installed in geo_db"
else
    fail "PostGIS extension is not installed in geo_db"
fi

echo ""
echo "4. Checking database access restrictions..."
if docker compose exec -T postgres psql -U auth_svc -d issue_db -c 'SELECT 1' 2>&1 | grep -q "FATAL.*permission denied"; then
    pass "auth_svc correctly denied access to issue_db"
else
    fail "auth_svc should not have access to issue_db"
fi

echo ""
echo "5. Checking RabbitMQ queues via management API..."
# Wait a moment for RabbitMQ to fully initialize
sleep 2

QUEUES_JSON=$(curl -s -u civiclink:changeme http://localhost:15672/api/queues)

CONSUMER_QUEUES=$(echo "$QUEUES_JSON" | jq '[.[] | select(.name | endswith(".dlq") | not)] | length')
DLQ_QUEUES=$(echo "$QUEUES_JSON" | jq '[.[] | select(.name | endswith(".dlq"))] | length')

if [ "$CONSUMER_QUEUES" -eq 15 ]; then
    pass "15 consumer queues found"
else
    fail "Expected 15 consumer queues, found $CONSUMER_QUEUES"
fi

if [ "$DLQ_QUEUES" -eq 5 ]; then
    pass "5 DLQs found"
else
    fail "Expected 5 DLQs, found $DLQ_QUEUES"
fi

echo ""
echo "============================================"
echo -e "${GREEN}All acceptance criteria passed!${NC}"
echo "============================================"
