# Task 10 Completion Summary

## Task: `geo-service` — data layer and coordinate validation

### Implementation Status: ✅ COMPLETE

## Implemented Scope

- Standard `services/geo-service/` layout with dependencies `express`, `pg`, `bottleneck`, `zod`, `swagger-ui-express`, `yaml`, workspace libs, and `amqplib` for consumers; uses Node 20 built-in `fetch`.
- Migrations:
  - `001_report_locations.sql` — `report_locations` with nullable `geom GEOGRAPHY(Point,4326)`, nullable `category`, `status DEFAULT 'Submitted'`, `status_event_at`, and GIST index on `geom`.
  - `002_geocode_cache.sql` — `geocode_cache`.
  - `003_processed_events.sql` — `processed_events` idempotency table.
- `SERVICE_AREA_BBOX` parsing (`minLng,minLat,maxLng,maxLat`, default whole world) at startup; throws on malformed, out-of-range, or inverted bounds.
- `POST /geo/validate` (no auth): out-of-range latitude/longitude returns `{ valid: false, reason: "coordinate out of range" }`; outside bbox returns `{ valid: false, reason: "outside service area" }`; valid coordinates return `{ valid: true }`; malformed payload returns `422`.
- `Dockerfile` and Compose block with `HEALTHCHECK` probing `http://127.0.0.1:3003/health`.
- Related geo-service fixes retained and verified in the working tree: reverse-geocode response contract alignment, nearby/markers parameter validation, marker response `category`, Property 9 timeout accommodation, and Property 10 marker data currency coverage.

## Acceptance Verification

| Criterion | Evidence |
| --- | --- |
| fast-check Property 3 (valid iff lat ∈ [-90,90], lng ∈ [-180,180], inside bbox) | Exact `Feature: civic-link, Property 3: Coordinate validation correctness` tag, `numRuns: 100` — passes |
| Boundary values (-90, 90, -180, 180) explicitly asserted | Boundary API/validation tests pass |
| Bbox parsing rejects malformed values at startup | `parseBbox`/config tests throw for malformed, out-of-range, and inverted values — pass |
| PostGIS migrations | Testcontainers PostGIS migration tests pass; live `geo_db` has `postgis` extension and all three migrations recorded in `schema_migrations` |
| Compose service reaches healthy | All 11 Compose services healthy, including `geo-service` |
| Related Property 9 and Property 10 | Exact tags present with `numRuns: 100` — pass (Property 9 ~99 s due to 1 req/s Bottleneck rate limit, per-test timeout 120 s) |

## Test Results

- `npm test -w @civic-link/geo-service`: **1 suite, 93 tests passed**
- Coverage: **96.96% statements / 95.45% branches / 100% functions / 96.87% lines**
- Root `npm test`: **exit 0**, lint + all workspaces pass

## Live Stack Verification

- `POST /geo/validate` live checks: `(-90,-180)` and `(90,180)` → `200 {"valid":true}`; `(91,0)` and `(0,-181)` → `200 {"valid":false,"reason":"coordinate out of range"}`; missing longitude → `422`; gateway `/api/geo/validate` → `200 {"valid":true}`.
- `GET /geo/reverse?lat=51.5074&lng=-0.1278` returned `{ "address": "..." }` and was correctly consumed by `issue-service`.
- Geo-service `/docs/` and issue-service `/docs/` return `200`; live `report.submitted` event synced `report_locations` geometry, category, status, and address.

## Notes

- All changes remain uncommitted; no commits were created.
- Related working-tree changes: `services/geo-service/__tests__/geo.test.js`, `services/geo-service/openapi.yaml`, `services/geo-service/package.json`, `services/geo-service/src/controllers/geo.controller.js`.
