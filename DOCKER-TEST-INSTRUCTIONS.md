# Docker Test Instructions for Task 4

## Prerequisites
Docker Desktop must be running on your Mac before you can test this task.

## Starting Docker Desktop

1. **Launch Docker Desktop:**
   - Open Docker Desktop from your Applications folder
   - Wait for Docker to fully start (the whale icon in the menu bar will stop animating)
   - You should see "Docker Desktop is running" in the menu

2. **Verify Docker is running:**
   ```bash
   docker ps
   ```
   This should return an empty list (not an error) if Docker is running.

## Running the Tests

Once Docker is running, execute these commands:

### 1. Start the Infrastructure Services
```bash
cd /Users/user/Desktop/Class/component-proj
docker compose up -d postgres rabbitmq mailpit
```

Expected output:
- Creating network "component-proj_civiclink-network"
- Creating volume "component-proj_pgdata"
- Creating volume "component-proj_rabbitmq-data"
- Starting civiclink-postgres
- Starting civiclink-rabbitmq
- Starting civiclink-mailpit

### 2. Wait for Services to be Healthy
```bash
docker compose ps
```

Wait until you see:
- `civiclink-postgres` with status "(healthy)"
- `civiclink-rabbitmq` with status "(healthy)"
- `civiclink-mailpit` with status "Up"

This usually takes 10-15 seconds.

### 3. Run Automated Verification
```bash
./scripts/verify-task-4.sh
```

This will check all acceptance criteria:
- ✓ Services are healthy
- ✓ All six databases exist
- ✓ PostGIS extension is installed
- ✓ Database access restrictions work
- ✓ 15 consumer queues + 5 DLQs are created

### 4. Manual Checks (Optional)

**List databases:**
```bash
docker compose exec postgres psql -U civiclink -c '\l'
```

**Test PostGIS:**
```bash
docker compose exec postgres psql -U geo_svc -d geo_db -c 'SELECT postgis_version()'
```

**Test access restriction:**
```bash
docker compose exec postgres psql -U auth_svc -d issue_db
# Should fail with: FATAL: permission denied for database "issue_db"
```

**Check RabbitMQ Web UI:**
- Open: http://localhost:15672
- Login: civiclink / changeme
- Go to "Queues" tab
- Verify 20 queues exist (15 consumer + 5 DLQ)

**Check Mailpit Web UI:**
- Open: http://localhost:8025
- Should see the Mailpit interface

## Stopping Services

When done testing:
```bash
docker compose down
```

To also remove volumes (clean slate):
```bash
docker compose down -v
```

## Troubleshooting

### "Cannot connect to Docker daemon"
- Docker Desktop is not running
- Start Docker Desktop and wait for it to fully initialize

### Services not becoming healthy
- Check logs: `docker compose logs postgres`
- Check logs: `docker compose logs rabbitmq`
- Try: `docker compose down -v && docker compose up -d`

### Permission errors in init.sh
- The script should be executable: `ls -l db-init/init.sh`
- If not: `chmod +x db-init/init.sh`

## Expected Results

If everything works correctly:
- All 3 services start and become healthy
- 6 databases are created with correct ownership
- PostGIS extension is available in geo_db
- Database access is properly restricted
- RabbitMQ has 20 queues (15 consumer + 5 DLQ)
- Mailpit is accessible for email testing

This completes Task 4!
