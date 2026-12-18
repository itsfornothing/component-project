#!/bin/bash
set -e

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<-EOSQL
    -- Create service roles with LOGIN
    CREATE ROLE auth_svc WITH LOGIN PASSWORD '$AUTH_DB_PASSWORD';
    CREATE ROLE issue_svc WITH LOGIN PASSWORD '$ISSUE_DB_PASSWORD';
    CREATE ROLE geo_svc WITH LOGIN PASSWORD '$GEO_DB_PASSWORD';
    CREATE ROLE workflow_svc WITH LOGIN PASSWORD '$WORKFLOW_DB_PASSWORD';
    CREATE ROLE notif_svc WITH LOGIN PASSWORD '$NOTIF_DB_PASSWORD';
    CREATE ROLE analytics_svc WITH LOGIN PASSWORD '$ANALYTICS_DB_PASSWORD';

    -- Create databases with respective owners
    CREATE DATABASE auth_db OWNER auth_svc;
    CREATE DATABASE issue_db OWNER issue_svc;
    CREATE DATABASE geo_db OWNER geo_svc;
    CREATE DATABASE workflow_db OWNER workflow_svc;
    CREATE DATABASE notification_db OWNER notif_svc;
    CREATE DATABASE analytics_db OWNER analytics_svc;

    -- Revoke public connect permissions
    REVOKE CONNECT ON DATABASE auth_db FROM PUBLIC;
    REVOKE CONNECT ON DATABASE issue_db FROM PUBLIC;
    REVOKE CONNECT ON DATABASE geo_db FROM PUBLIC;
    REVOKE CONNECT ON DATABASE workflow_db FROM PUBLIC;
    REVOKE CONNECT ON DATABASE notification_db FROM PUBLIC;
    REVOKE CONNECT ON DATABASE analytics_db FROM PUBLIC;
EOSQL

# Connect to geo_db and enable PostGIS extension
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "geo_db" <<-EOSQL
    CREATE EXTENSION IF NOT EXISTS postgis;
EOSQL
