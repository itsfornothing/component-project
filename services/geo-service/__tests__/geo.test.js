'use strict';

/**
 * Tests for geo-service coordinate validation, spatial queries,
 * reverse geocoding, consumers, and map markers.
 *
 * Feature: civic-link, Property 3: Coordinate validation correctness
 * Feature: civic-link, Property 9: Reverse geocoding cache hit consistency
 * Feature: civic-link, Property 10: Marker data currency
 * Validates: Requirements 8.1, 8.2, 8.3, 9.1–9.5, 10.1–10.4, 25.2
 */

const http = require('http');
const request = require('supertest');
const fc = require('fast-check');
const path = require('path');
const { randomUUID } = require('crypto');
const { startPostgres } = require('@civic-link/service-kit/test-utils');
const { runMigrations } = require('@civic-link/service-kit');
const { createAuth } = require('@civic-link/auth-middleware');
const { makeTestKeys } = require('@civic-link/auth-middleware/test-utils');
const { validate } = require('@civic-link/event-contracts');
const { createApp } = require('../src/app');
const { validateCoordinates } = require('../src/services/validate.service');
const { parseBbox, loadConfig } = require('../src/config');
const { handleReportSubmitted } = require('../src/consumers/reportSubmitted.handler');
const { handleReportStatusChanged } = require('../src/consumers/reportStatusChanged.handler');

const jestOpenAPI = require('jest-openapi').default;
jestOpenAPI(path.resolve(__dirname, '../openapi.yaml'));

// ---------------------------------------------------------------------------
// Setup / teardown
// ---------------------------------------------------------------------------
let pg;
let pool;
let app;
let testKeys;
let auth;

// Nominatim stub server
let nominatimStub;
let nominatimUrl;
let nominatimCallCount = 0;
let nominatimResponseBody = JSON.stringify({ display_name: 'Test Address' });
let nominatimStatus = 200;

const WHOLE_WORLD_BBOX = { minLng: -180, minLat: -90, maxLng: 180, maxLat: 90 };
const SMALL_BBOX = { minLng: -1, minLat: 51, maxLng: 1, maxLat: 52 }; // roughly London

function makeEnvelope(eventType, data, overrides = {}) {
  return {
    eventId: randomUUID(),
    eventType,
    version: 1,
    occurredAt: new Date().toISOString(),
    producer: 'test',
    data,
    ...overrides,
  };
}

beforeAll(async () => {
  // Start stub Nominatim server
  await new Promise((resolve) => {
    nominatimStub = http.createServer((_req, res) => {
      nominatimCallCount++;
      res.writeHead(nominatimStatus, { 'Content-Type': 'application/json' });
      res.end(nominatimStatus === 200 ? nominatimResponseBody : 'error');
    });
    nominatimStub.listen(0, '127.0.0.1', () => {
      const { port } = nominatimStub.address();
      nominatimUrl = `http://127.0.0.1:${port}`;
      resolve();
    });
  });

  pg = await startPostgres({ postgis: true });
  pool = pg.pool;

  const migrationsDir = path.join(__dirname, '../src/migrations');
  await runMigrations(pool, migrationsDir);

  testKeys = makeTestKeys();
  auth = createAuth({ getKey: testKeys.getKey });

  app = createApp({
    pool,
    bbox: WHOLE_WORLD_BBOX,
    config: {
      nominatim: {
        baseUrl: nominatimUrl,
        userAgent: 'CivicLinkTest/1.0',
      },
    },
    auth,
  });
}, 120000);

afterAll(async () => {
  if (nominatimStub) await new Promise((resolve) => nominatimStub.close(resolve));
  if (pg) await pg.stop();
});

// Reset stub counters between tests
beforeEach(async () => {
  nominatimCallCount = 0;
  nominatimStatus = 200;
  nominatimResponseBody = JSON.stringify({ display_name: 'Test Address' });

  // Clear data tables (preserve processed_events for idempotency tests that need it)
  await pool.query('DELETE FROM report_locations');
  await pool.query('DELETE FROM geocode_cache');
  await pool.query('DELETE FROM processed_events');
});

// ---------------------------------------------------------------------------
// Unit tests: validateCoordinates service function
// ---------------------------------------------------------------------------
describe('validateCoordinates (unit)', () => {
  describe('coordinate range checks', () => {
    it('accepts valid coordinates within whole-world bbox', () => {
      expect(validateCoordinates(0, 0, WHOLE_WORLD_BBOX)).toEqual({ valid: true });
      expect(validateCoordinates(51.5074, -0.1278, WHOLE_WORLD_BBOX)).toEqual({ valid: true });
    });

    it('accepts boundary values: lat=-90', () => {
      expect(validateCoordinates(-90, 0, WHOLE_WORLD_BBOX)).toEqual({ valid: true });
    });

    it('accepts boundary values: lat=90', () => {
      expect(validateCoordinates(90, 0, WHOLE_WORLD_BBOX)).toEqual({ valid: true });
    });

    it('accepts boundary values: lng=-180', () => {
      expect(validateCoordinates(0, -180, WHOLE_WORLD_BBOX)).toEqual({ valid: true });
    });

    it('accepts boundary values: lng=180', () => {
      expect(validateCoordinates(0, 180, WHOLE_WORLD_BBOX)).toEqual({ valid: true });
    });

    it('rejects latitude > 90', () => {
      expect(validateCoordinates(90.001, 0, WHOLE_WORLD_BBOX)).toEqual({
        valid: false,
        reason: 'coordinate out of range',
      });
    });

    it('rejects latitude < -90', () => {
      expect(validateCoordinates(-90.001, 0, WHOLE_WORLD_BBOX)).toEqual({
        valid: false,
        reason: 'coordinate out of range',
      });
    });

    it('rejects longitude > 180', () => {
      expect(validateCoordinates(0, 180.001, WHOLE_WORLD_BBOX)).toEqual({
        valid: false,
        reason: 'coordinate out of range',
      });
    });

    it('rejects longitude < -180', () => {
      expect(validateCoordinates(0, -180.001, WHOLE_WORLD_BBOX)).toEqual({
        valid: false,
        reason: 'coordinate out of range',
      });
    });

    it.each([
      ['NaN latitude', Number.NaN, 0],
      ['NaN longitude', 0, Number.NaN],
      ['Infinity latitude', Infinity, 0],
      ['-Infinity latitude', -Infinity, 0],
      ['Infinity longitude', 0, Infinity],
      ['-Infinity longitude', 0, -Infinity],
      ['undefined latitude', undefined, 0],
      ['string latitude', '51.5', 0],
    ])('rejects non-finite/non-numeric coordinates (%s)', (_label, lat, lng) => {
      expect(validateCoordinates(lat, lng, WHOLE_WORLD_BBOX)).toEqual({
        valid: false,
        reason: 'coordinate out of range',
      });
    });
  });

  describe('service-area bbox checks', () => {
    it('accepts coordinates inside a small bbox', () => {
      expect(validateCoordinates(51.5, 0, SMALL_BBOX)).toEqual({ valid: true });
    });

    it('rejects coordinates outside the small bbox (too far north)', () => {
      expect(validateCoordinates(53, 0, SMALL_BBOX)).toEqual({
        valid: false,
        reason: 'outside service area',
      });
    });

    it('rejects coordinates outside the small bbox (too far south)', () => {
      expect(validateCoordinates(50, 0, SMALL_BBOX)).toEqual({
        valid: false,
        reason: 'outside service area',
      });
    });

    it('rejects coordinates outside the small bbox (too far east)', () => {
      expect(validateCoordinates(51.5, 2, SMALL_BBOX)).toEqual({
        valid: false,
        reason: 'outside service area',
      });
    });

    it('accepts bbox boundary values as valid (minLat, minLng)', () => {
      expect(validateCoordinates(SMALL_BBOX.minLat, SMALL_BBOX.minLng, SMALL_BBOX)).toEqual({
        valid: true,
      });
    });

    it('accepts bbox boundary values as valid (maxLat, maxLng)', () => {
      expect(validateCoordinates(SMALL_BBOX.maxLat, SMALL_BBOX.maxLng, SMALL_BBOX)).toEqual({
        valid: true,
      });
    });

    it('coordinate out of range takes priority over outside service area', () => {
      // Even with a bbox that could match, an out-of-range coordinate returns the range error
      expect(validateCoordinates(100, 0, WHOLE_WORLD_BBOX)).toEqual({
        valid: false,
        reason: 'coordinate out of range',
      });
    });
  });
});

// ---------------------------------------------------------------------------
// Unit tests: parseBbox
// ---------------------------------------------------------------------------
describe('parseBbox (unit)', () => {
  it('parses a valid bbox string', () => {
    expect(parseBbox('-1,51,1,52')).toEqual({
      minLng: -1,
      minLat: 51,
      maxLng: 1,
      maxLat: 52,
    });
  });

  it('defaults to whole world when env var is absent', () => {
    expect(parseBbox(undefined)).toEqual({
      minLng: -180,
      minLat: -90,
      maxLng: 180,
      maxLat: 90,
    });
  });

  it('throws on a non-numeric value', () => {
    expect(() => parseBbox('-1,abc,1,52')).toThrow(/Invalid SERVICE_AREA_BBOX/);
  });

  it('throws on wrong number of values', () => {
    expect(() => parseBbox('-1,51,1')).toThrow(/Invalid SERVICE_AREA_BBOX/);
  });

  it('throws when min > max', () => {
    expect(() => parseBbox('1,52,-1,51')).toThrow(/min values must be <= max/);
  });

  it('accepts surrounding whitespace around values', () => {
    expect(parseBbox(' -1, 51, 1, 52 ')).toEqual({
      minLng: -1,
      minLat: 51,
      maxLng: 1,
      maxLat: 52,
    });
  });

  it('throws on an empty value between commas', () => {
    expect(() => parseBbox('-1,,1,52')).toThrow(/Invalid SERVICE_AREA_BBOX/);
    expect(() => parseBbox('-1, ,1,52')).toThrow(/Invalid SERVICE_AREA_BBOX/);
  });

  it.each(['-181,0,0,0', '-180,-91,180,90', '-180,-90,181,90', '-180,-90,180,91', '0x10,0,20,30'])(
    'throws on malformed or out-of-range value: %s',
    (raw) => {
      expect(() => parseBbox(raw)).toThrow(/SERVICE_AREA_BBOX/);
    }
  );

  it('treats an empty string as the whole-world default', () => {
    expect(parseBbox('')).toEqual(WHOLE_WORLD_BBOX);
  });
});

// ---------------------------------------------------------------------------
// Unit tests: loadConfig
// ---------------------------------------------------------------------------
describe('loadConfig (unit)', () => {
  const ENV_KEYS = [
    'GEO_DATABASE_URL',
    'GEO_PORT',
    'RABBITMQ_URL',
    'AUTH_JWKS_URL',
    'SERVICE_AREA_BBOX',
    'NOMINATIM_BASE_URL',
    'NOMINATIM_USER_AGENT',
  ];
  let saved;

  beforeEach(() => {
    saved = {};
    for (const key of ENV_KEYS) {
      saved[key] = process.env[key];
      delete process.env[key];
    }
  });

  afterEach(() => {
    for (const key of ENV_KEYS) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  });

  function setRequiredEnv() {
    process.env.GEO_DATABASE_URL = 'postgresql://geo_svc:secret@localhost:5432/geo_db';
    process.env.GEO_PORT = '3003';
    process.env.RABBITMQ_URL = 'amqp://guest:guest@localhost:5672';
    process.env.AUTH_JWKS_URL = 'http://localhost:3001/.well-known/jwks.json';
  }

  it('throws listing missing required environment variables', () => {
    expect(() => loadConfig()).toThrow(/Missing required environment variables/);
  });

  it('parses defaults, including whole-world bbox', () => {
    setRequiredEnv();
    const config = loadConfig();
    expect(config.database.url).toBe('postgresql://geo_svc:secret@localhost:5432/geo_db');
    expect(config.port).toBe(3003);
    expect(config.rabbitmq.url).toBe('amqp://guest:guest@localhost:5672');
    expect(config.auth.jwksUrl).toBe('http://localhost:3001/.well-known/jwks.json');
    expect(config.bbox).toEqual(WHOLE_WORLD_BBOX);
    expect(config.nominatim).toEqual({
      baseUrl: 'https://nominatim.openstreetmap.org',
      userAgent: 'CivicLink/1.0 (course project)',
    });
  });

  it('parses a custom SERVICE_AREA_BBOX and Nominatim env vars', () => {
    setRequiredEnv();
    process.env.SERVICE_AREA_BBOX = '-1,51,1,52';
    process.env.NOMINATIM_BASE_URL = 'http://nominatim.test';
    process.env.NOMINATIM_USER_AGENT = 'CivicLinkTest/1.0';
    const config = loadConfig();
    expect(config.bbox).toEqual({ minLng: -1, minLat: 51, maxLng: 1, maxLat: 52 });
    expect(config.nominatim).toEqual({
      baseUrl: 'http://nominatim.test',
      userAgent: 'CivicLinkTest/1.0',
    });
  });

  it('throws on malformed SERVICE_AREA_BBOX at startup', () => {
    setRequiredEnv();
    process.env.SERVICE_AREA_BBOX = 'not-a-bbox';
    expect(() => loadConfig()).toThrow(/Invalid SERVICE_AREA_BBOX/);
  });
});

// ---------------------------------------------------------------------------
// Property 3: Coordinate validation correctness
// Feature: civic-link, Property 3: Coordinate validation correctness
// Validates: Requirements 8.1, 8.2, 8.3
// ---------------------------------------------------------------------------
describe('Feature: civic-link, Property 3: Coordinate validation correctness', () => {
  // Test with whole-world bbox (effectively only range checks matter)
  it('valid iff lat ∈ [-90,90] AND lng ∈ [-180,180] with whole-world bbox', () => {
    fc.assert(
      fc.property(
        fc.double({ min: -200, max: 200 }),
        fc.double({ min: -360, max: 360 }),
        (lat, lng) => {
          const result = validateCoordinates(lat, lng, WHOLE_WORLD_BBOX);
          const shouldBeValid =
            Number.isFinite(lat) &&
            Number.isFinite(lng) &&
            lat >= -90 &&
            lat <= 90 &&
            lng >= -180 &&
            lng <= 180;
          if (shouldBeValid) {
            return result.valid === true;
          } else {
            return result.valid === false && result.reason === 'coordinate out of range';
          }
        }
      ),
      { numRuns: 100 }
    );
  });

  // Test with a constrained bbox
  it('valid iff in range AND inside bbox', () => {
    const bbox = { minLng: -10, minLat: 40, maxLng: 10, maxLat: 60 };
    fc.assert(
      fc.property(
        fc.double({ min: -100, max: 100 }),
        fc.double({ min: -20, max: 20 }),
        (lat, lng) => {
          const result = validateCoordinates(lat, lng, bbox);
          const inRange =
            Number.isFinite(lat) &&
            Number.isFinite(lng) &&
            lat >= -90 &&
            lat <= 90 &&
            lng >= -180 &&
            lng <= 180;
          const inBbox =
            lat >= bbox.minLat && lat <= bbox.maxLat && lng >= bbox.minLng && lng <= bbox.maxLng;

          if (!inRange) {
            return result.valid === false && result.reason === 'coordinate out of range';
          } else if (!inBbox) {
            return result.valid === false && result.reason === 'outside service area';
          } else {
            return result.valid === true;
          }
        }
      ),
      { numRuns: 100 }
    );
  });
});

// ---------------------------------------------------------------------------
// Supertest API tests: POST /geo/validate
// ---------------------------------------------------------------------------
describe('POST /geo/validate (API)', () => {
  it('returns { valid: true } for valid coordinates', async () => {
    const res = await request(app)
      .post('/geo/validate')
      .send({ latitude: 51.5074, longitude: -0.1278 });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ valid: true });
    expect(res).toSatisfyApiSpec();
  });

  it('returns { valid: true } for boundary value lat=-90', async () => {
    const res = await request(app).post('/geo/validate').send({ latitude: -90, longitude: 0 });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ valid: true });
    expect(res).toSatisfyApiSpec();
  });

  it('returns { valid: true } for boundary value lat=90', async () => {
    const res = await request(app).post('/geo/validate').send({ latitude: 90, longitude: 0 });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ valid: true });
    expect(res).toSatisfyApiSpec();
  });

  it('returns { valid: true } for boundary value lng=-180', async () => {
    const res = await request(app).post('/geo/validate').send({ latitude: 0, longitude: -180 });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ valid: true });
    expect(res).toSatisfyApiSpec();
  });

  it('returns { valid: true } for boundary value lng=180', async () => {
    const res = await request(app).post('/geo/validate').send({ latitude: 0, longitude: 180 });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ valid: true });
    expect(res).toSatisfyApiSpec();
  });

  it('returns { valid: false, reason: "coordinate out of range" } for lat > 90', async () => {
    const res = await request(app).post('/geo/validate').send({ latitude: 91, longitude: 0 });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ valid: false, reason: 'coordinate out of range' });
    expect(res).toSatisfyApiSpec();
  });

  it('returns { valid: false, reason: "coordinate out of range" } for lat < -90', async () => {
    const res = await request(app).post('/geo/validate').send({ latitude: -91, longitude: 0 });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ valid: false, reason: 'coordinate out of range' });
    expect(res).toSatisfyApiSpec();
  });

  it('returns { valid: false, reason: "coordinate out of range" } for lng > 180', async () => {
    const res = await request(app).post('/geo/validate').send({ latitude: 0, longitude: 181 });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ valid: false, reason: 'coordinate out of range' });
    expect(res).toSatisfyApiSpec();
  });

  it('returns { valid: false, reason: "coordinate out of range" } for lng < -180', async () => {
    const res = await request(app).post('/geo/validate').send({ latitude: 0, longitude: -181 });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ valid: false, reason: 'coordinate out of range' });
    expect(res).toSatisfyApiSpec();
  });

  it('returns 422 for missing latitude', async () => {
    const res = await request(app).post('/geo/validate').send({ longitude: 0 });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res).toSatisfyApiSpec();
  });

  it('returns 422 for missing longitude', async () => {
    const res = await request(app).post('/geo/validate').send({ latitude: 0 });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res).toSatisfyApiSpec();
  });

  it('returns 422 for non-numeric latitude', async () => {
    const res = await request(app).post('/geo/validate').send({ latitude: 'abc', longitude: 0 });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res).toSatisfyApiSpec();
  });

  it('returns 400 MALFORMED_REQUEST for malformed JSON body', async () => {
    const res = await request(app)
      .post('/geo/validate')
      .set('Content-Type', 'application/json')
      .send('{"latitude": 51.5,');

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('MALFORMED_REQUEST');
    expect(res).toSatisfyApiSpec();
  });

  describe('with constrained bbox', () => {
    let bboxApp;

    beforeAll(() => {
      bboxApp = createApp({
        pool,
        bbox: SMALL_BBOX,
        config: {
          nominatim: { baseUrl: nominatimUrl, userAgent: 'CivicLinkTest/1.0' },
        },
      });
    });

    it('returns { valid: true } for coordinates inside bbox', async () => {
      const res = await request(bboxApp)
        .post('/geo/validate')
        .send({ latitude: 51.5, longitude: 0 });
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ valid: true });
      expect(res).toSatisfyApiSpec();
    });

    it('returns { valid: false, reason: "outside service area" } for coordinates outside bbox', async () => {
      const res = await request(bboxApp).post('/geo/validate').send({ latitude: 53, longitude: 0 });
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ valid: false, reason: 'outside service area' });
      expect(res).toSatisfyApiSpec();
    });
  });
});

// ---------------------------------------------------------------------------
// GET /health
// ---------------------------------------------------------------------------
describe('GET /health', () => {
  it('returns { status: "ok" }', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
    expect(res).toSatisfyApiSpec();
  });
});

describe('GET /docs', () => {
  it('serves the Swagger UI generated from openapi.yaml', async () => {
    const res = await request(app).get('/docs/');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/html/);
    expect(res.text).toMatch(/swagger-ui/);
  });
});

// ---------------------------------------------------------------------------
// Database schema (migrations)
// ---------------------------------------------------------------------------
describe('Database schema (migrations)', () => {
  it('enables PostGIS and creates report_locations with a nullable geography column and GIST index', async () => {
    const ext = await pool.query("SELECT extname FROM pg_extension WHERE extname = 'postgis'");
    expect(ext.rows).toHaveLength(1);

    const cols = await pool.query(
      `SELECT column_name, data_type, udt_name, is_nullable, column_default
       FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'report_locations'`
    );
    const byName = Object.fromEntries(cols.rows.map((r) => [r.column_name, r]));

    expect(byName.report_id).toBeDefined();
    expect(byName.report_id.is_nullable).toBe('NO');
    expect(byName.geom).toBeDefined();
    expect(byName.geom.udt_name).toBe('geography');
    expect(byName.geom.is_nullable).toBe('YES');
    expect(byName.address_text).toBeDefined();
    expect(byName.category).toBeDefined();
    expect(byName.category.is_nullable).toBe('YES');
    expect(byName.status).toBeDefined();
    expect(byName.status.is_nullable).toBe('NO');
    expect(byName.status.column_default).toMatch(/'Submitted'/);
    expect(byName.status_event_at.data_type).toBe('timestamp with time zone');
    expect(byName.status_event_at.is_nullable).toBe('YES');
    expect(byName.created_at.is_nullable).toBe('NO');

    const indexes = await pool.query(
      "SELECT indexdef FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'report_locations'"
    );
    expect(indexes.rows.some((r) => /USING gist \(geom\)/i.test(r.indexdef))).toBe(true);
  });

  it('defaults status to Submitted and allows nullable geom/category', async () => {
    const reportId = randomUUID();
    const res = await pool.query(
      'INSERT INTO report_locations (report_id) VALUES ($1) RETURNING status, geom, category, status_event_at',
      [reportId]
    );
    expect(res.rows[0]).toEqual({
      status: 'Submitted',
      geom: null,
      category: null,
      status_event_at: null,
    });
    await pool.query('DELETE FROM report_locations WHERE report_id = $1', [reportId]);
  });

  it('creates geocode_cache and processed_events with the expected columns', async () => {
    const tables = await pool.query(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = 'public' AND table_name IN ('geocode_cache', 'processed_events')
       ORDER BY table_name`
    );
    expect(tables.rows.map((r) => r.table_name)).toEqual(['geocode_cache', 'processed_events']);

    const cacheCols = await pool.query(
      `SELECT column_name, data_type, is_nullable FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'geocode_cache'`
    );
    const cacheByName = Object.fromEntries(cacheCols.rows.map((r) => [r.column_name, r]));
    expect(cacheByName.key.is_nullable).toBe('NO');
    expect(cacheByName.response.data_type).toBe('jsonb');
    expect(cacheByName.response.is_nullable).toBe('NO');
    expect(cacheByName.created_at.is_nullable).toBe('NO');

    const processedCols = await pool.query(
      `SELECT column_name, is_nullable FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'processed_events'`
    );
    const processedByName = Object.fromEntries(processedCols.rows.map((r) => [r.column_name, r]));
    expect(processedByName.event_id.is_nullable).toBe('NO');
    expect(processedByName.processed_at.is_nullable).toBe('NO');
  });

  it('re-running migrations is idempotent', async () => {
    const before = await pool.query('SELECT COUNT(*)::int AS count FROM schema_migrations');
    await runMigrations(pool, path.join(__dirname, '../src/migrations'));
    const after = await pool.query('SELECT COUNT(*)::int AS count FROM schema_migrations');
    expect(before.rows[0].count).toBe(3);
    expect(after.rows[0].count).toBe(before.rows[0].count);
  });
});

// ---------------------------------------------------------------------------
// Consumer unit tests
// ---------------------------------------------------------------------------
describe('handleReportSubmitted (consumer)', () => {
  it('inserts a report_locations row with correct fields', async () => {
    const reportId = randomUUID();
    const envelope = makeEnvelope('report.submitted', {
      reportId,
      citizenId: randomUUID(),
      category: 'Roads',
      title: 'Test',
      latitude: 51.5,
      longitude: -0.1,
      addressText: '10 Test St',
      createdAt: new Date().toISOString(),
    });

    await handleReportSubmitted({ pool, envelope });

    const row = await pool.query(
      `SELECT report_id, address_text, category, status,
              ST_Y(geom::geometry) AS lat, ST_X(geom::geometry) AS lng
       FROM report_locations WHERE report_id = $1`,
      [reportId]
    );
    expect(row.rows).toHaveLength(1);
    expect(row.rows[0].address_text).toBe('10 Test St');
    expect(row.rows[0].category).toBe('Roads');
    expect(row.rows[0].status).toBe('Submitted');
    expect(parseFloat(row.rows[0].lat)).toBeCloseTo(51.5, 4);
    expect(parseFloat(row.rows[0].lng)).toBeCloseTo(-0.1, 4);
  });

  it('is idempotent — duplicate envelope does nothing', async () => {
    const reportId = randomUUID();
    const envelope = makeEnvelope('report.submitted', {
      reportId,
      citizenId: randomUUID(),
      category: 'Water',
      title: 'T',
      latitude: 10,
      longitude: 10,
      addressText: null,
      createdAt: new Date().toISOString(),
    });

    await handleReportSubmitted({ pool, envelope });
    await handleReportSubmitted({ pool, envelope }); // duplicate

    const rows = await pool.query('SELECT * FROM report_locations WHERE report_id = $1', [
      reportId,
    ]);
    expect(rows.rows).toHaveLength(1);
  });

  it('does NOT overwrite status when conflict (status_changed arrived first)', async () => {
    const reportId = randomUUID();

    // Simulate status_changed arriving first
    const statusEnv = makeEnvelope('report.status_changed', {
      reportId,
      fromStatus: 'Submitted',
      toStatus: 'Assigned',
      changedBy: randomUUID(),
      viaAssignment: true,
      note: null,
    });
    await handleReportStatusChanged({ pool, envelope: statusEnv });

    // Now submitted arrives
    const submittedEnv = makeEnvelope('report.submitted', {
      reportId,
      citizenId: randomUUID(),
      category: 'Drainage',
      title: 'T',
      latitude: 20,
      longitude: 20,
      addressText: 'Some Road',
      createdAt: new Date().toISOString(),
    });
    await handleReportSubmitted({ pool, envelope: submittedEnv });

    const row = await pool.query(
      `SELECT status, category, address_text,
              ST_Y(geom::geometry) AS lat, ST_X(geom::geometry) AS lng
       FROM report_locations WHERE report_id = $1`,
      [reportId]
    );
    // Status should still be Assigned (not reset to Submitted)
    expect(row.rows[0].status).toBe('Assigned');
    // But spatial/metadata fields should be filled
    expect(row.rows[0].category).toBe('Drainage');
    expect(row.rows[0].address_text).toBe('Some Road');
    expect(parseFloat(row.rows[0].lat)).toBeCloseTo(20, 4);
    expect(parseFloat(row.rows[0].lng)).toBeCloseTo(20, 4);
  });
});

describe('handleReportStatusChanged (consumer)', () => {
  it('inserts a row when no prior row exists (status_changed before submitted)', async () => {
    const reportId = randomUUID();
    const envelope = makeEnvelope('report.status_changed', {
      reportId,
      fromStatus: 'Submitted',
      toStatus: 'Assigned',
      changedBy: randomUUID(),
      viaAssignment: true,
      note: null,
    });

    await handleReportStatusChanged({ pool, envelope });

    const row = await pool.query('SELECT status, geom FROM report_locations WHERE report_id = $1', [
      reportId,
    ]);
    expect(row.rows).toHaveLength(1);
    expect(row.rows[0].status).toBe('Assigned');
    expect(row.rows[0].geom).toBeNull(); // no geom yet
  });

  it('updates status only when new event is newer', async () => {
    const reportId = randomUUID();
    const t1 = new Date('2024-01-01T10:00:00Z').toISOString();
    const t2 = new Date('2024-01-01T10:05:00Z').toISOString();

    const env1 = makeEnvelope(
      'report.status_changed',
      {
        reportId,
        fromStatus: 'Submitted',
        toStatus: 'Assigned',
        changedBy: randomUUID(),
        viaAssignment: true,
        note: null,
      },
      { occurredAt: t2 }
    );
    await handleReportStatusChanged({ pool, envelope: env1 });

    // Try to apply an older event — should NOT overwrite
    const env2 = makeEnvelope(
      'report.status_changed',
      {
        reportId,
        fromStatus: 'Submitted',
        toStatus: 'Submitted',
        changedBy: randomUUID(),
        viaAssignment: false,
        note: null,
      },
      { occurredAt: t1 }
    );
    await handleReportStatusChanged({ pool, envelope: env2 });

    const row = await pool.query('SELECT status FROM report_locations WHERE report_id = $1', [
      reportId,
    ]);
    expect(row.rows[0].status).toBe('Assigned'); // older event did not overwrite
  });

  it('is idempotent — duplicate envelope does nothing', async () => {
    const reportId = randomUUID();
    const envelope = makeEnvelope('report.status_changed', {
      reportId,
      fromStatus: 'Submitted',
      toStatus: 'InProgress',
      changedBy: randomUUID(),
      viaAssignment: false,
      note: null,
    });

    await handleReportStatusChanged({ pool, envelope });
    await handleReportStatusChanged({ pool, envelope }); // duplicate

    const rows = await pool.query('SELECT * FROM report_locations WHERE report_id = $1', [
      reportId,
    ]);
    expect(rows.rows).toHaveLength(1);
    expect(rows.rows[0].status).toBe('InProgress');
  });
});

// ---------------------------------------------------------------------------
// GET /geo/nearby (API)
// ---------------------------------------------------------------------------
describe('GET /geo/nearby (API)', () => {
  let token;

  beforeAll(() => {
    token = testKeys.signToken({ sub: randomUUID(), role: 'citizen' });
  });

  it('returns reports within radius', async () => {
    const reportId = randomUUID();
    // Insert a report at 51.5074, -0.1278 (London)
    await handleReportSubmitted({
      pool,
      envelope: makeEnvelope('report.submitted', {
        reportId,
        citizenId: randomUUID(),
        category: 'Roads',
        title: 'Test',
        latitude: 51.5074,
        longitude: -0.1278,
        addressText: null,
        createdAt: new Date().toISOString(),
      }),
    });

    // Query within 1km
    const res = await request(app)
      .get('/geo/nearby')
      .query({ lat: 51.5074, lng: -0.1278, radius: 1000 })
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.results).toHaveLength(1);
    expect(res.body.results[0].reportId).toBe(reportId);
    expect(res).toSatisfyApiSpec();
  });

  it('excludes reports outside radius', async () => {
    const nearbyId = randomUUID();
    const farId = randomUUID();

    // Insert a report at London centre
    await handleReportSubmitted({
      pool,
      envelope: makeEnvelope('report.submitted', {
        reportId: nearbyId,
        citizenId: randomUUID(),
        category: 'Roads',
        title: 'Near',
        latitude: 51.5074,
        longitude: -0.1278,
        addressText: null,
        createdAt: new Date().toISOString(),
      }),
    });

    // Insert a report ~40km away (Watford, UK ≈ 40km from London centre)
    await handleReportSubmitted({
      pool,
      envelope: makeEnvelope('report.submitted', {
        reportId: farId,
        citizenId: randomUUID(),
        category: 'Roads',
        title: 'Far',
        latitude: 51.6565,
        longitude: -0.3903,
        addressText: null,
        createdAt: new Date().toISOString(),
      }),
    });

    // Query within 1km — only the nearby report should appear
    const res = await request(app)
      .get('/geo/nearby')
      .query({ lat: 51.5074, lng: -0.1278, radius: 1000 })
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    const ids = res.body.results.map((r) => r.reportId);
    expect(ids).toContain(nearbyId);
    expect(ids).not.toContain(farId);
    expect(res).toSatisfyApiSpec();
  });

  it('returns 422 for missing lat', async () => {
    const res = await request(app)
      .get('/geo/nearby')
      .query({ lng: -0.1278, radius: 1000 })
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(422);
    expect(res).toSatisfyApiSpec();
  });

  it('returns 422 for radius > 50000', async () => {
    const res = await request(app)
      .get('/geo/nearby')
      .query({ lat: 51.5, lng: -0.1, radius: 60000 })
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(422);
    expect(res).toSatisfyApiSpec();
  });

  it('accepts radius=0 (OpenAPI minimum 0)', async () => {
    const res = await request(app)
      .get('/geo/nearby')
      .query({ lat: 10, lng: 10, radius: 0 })
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res).toSatisfyApiSpec();
  });

  it('returns 422 for negative or non-numeric radius/limit values', async () => {
    const badQueries = [
      { lat: 51.5, lng: -0.1, radius: -1 },
      { lat: 51.5, lng: -0.1, radius: 'abc' },
      { lat: 51.5, lng: -0.1, radius: 1000, limit: 0 },
      { lat: 51.5, lng: -0.1, radius: 1000, limit: 1.5 },
      { lat: 51.5, lng: -0.1, radius: 1000, limit: 'abc' },
      { lat: 'Infinity', lng: -0.1, radius: 1000 },
    ];
    for (const query of badQueries) {
      const res = await request(app)
        .get('/geo/nearby')
        .query(query)
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(422);
      expect(res).toSatisfyApiSpec();
    }
  });

  it('defaults limit to 100 and honors explicit limit', async () => {
    await pool.query(
      `INSERT INTO report_locations (report_id, geom, category, status)
       SELECT gen_random_uuid(),
              ST_SetSRID(ST_MakePoint(10, 10), 4326)::geography,
              'NearbyLimitTest',
              'Submitted'
       FROM generate_series(1, 105)`
    );

    try {
      const defaultRes = await request(app)
        .get('/geo/nearby')
        .query({ lat: 10, lng: 10, radius: 1000 })
        .set('Authorization', `Bearer ${token}`);
      expect(defaultRes.status).toBe(200);
      expect(defaultRes.body.results).toHaveLength(100);

      const limitedRes = await request(app)
        .get('/geo/nearby')
        .query({ lat: 10, lng: 10, radius: 1000, limit: 3 })
        .set('Authorization', `Bearer ${token}`);
      expect(limitedRes.status).toBe(200);
      expect(limitedRes.body.results).toHaveLength(3);
    } finally {
      await pool.query("DELETE FROM report_locations WHERE category = 'NearbyLimitTest'");
    }
  });

  it('requires authentication', async () => {
    const res = await request(app).get('/geo/nearby').query({ lat: 51.5, lng: -0.1, radius: 1000 });
    expect(res.status).toBe(401);
  });
});

// ---------------------------------------------------------------------------
// GET /geo/reverse (API)
// ---------------------------------------------------------------------------
describe('GET /geo/reverse (API)', () => {
  it('returns address from Nominatim stub', async () => {
    nominatimResponseBody = JSON.stringify({ display_name: 'Stub Address, London' });
    const res = await request(app).get('/geo/reverse').query({ lat: 51.5074, lng: -0.1278 });
    expect(res.status).toBe(200);
    expect(res.body.address).toBe('Stub Address, London');
    expect(res).toSatisfyApiSpec();
  });

  it('returns fallback string when Nominatim returns 503', async () => {
    nominatimStatus = 503;
    const res = await request(app).get('/geo/reverse').query({ lat: 48.8566, lng: 2.3522 });
    expect(res.status).toBe(200);
    expect(res.body.address).toBe('48.8566, 2.3522');
    expect(res).toSatisfyApiSpec();
  });

  it('caches result — second call does not hit Nominatim again', async () => {
    nominatimResponseBody = JSON.stringify({ display_name: 'Cached Address' });
    nominatimCallCount = 0;

    // Clear cache for this coordinate
    await pool.query("DELETE FROM geocode_cache WHERE key LIKE '51.50740%'");

    await request(app).get('/geo/reverse').query({ lat: 51.5074, lng: -0.1278 });
    const countAfterFirst = nominatimCallCount;

    await request(app).get('/geo/reverse').query({ lat: 51.5074, lng: -0.1278 });
    expect(nominatimCallCount).toBe(countAfterFirst); // no additional call
  });

  it('starts the 2s timeout when the request is dequeued, not while it is queued', async () => {
    const { reverseGeocode } = require('../src/services/reverse.service');
    const slowLat = 12.34567;
    const slowLng = 12.34567;
    const fastLat = 23.45678;
    const fastLng = 23.45678;

    const localStub = http.createServer((req, res) => {
      const url = new URL(req.url, 'http://127.0.0.1');
      if (url.searchParams.get('lat') === String(slowLat)) {
        const timer = setTimeout(() => {
          try {
            if (!res.writableEnded) {
              res.writeHead(200, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ display_name: 'Too Slow' }));
            }
          } catch {
            // socket already aborted
          }
        }, 2400);
        timer.unref?.();
        res.on('close', () => clearTimeout(timer));
      } else {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ display_name: 'Fast Address' }));
      }
    });

    await new Promise((resolve) => localStub.listen(0, '127.0.0.1', resolve));
    const { port } = localStub.address();
    const nominatim = { baseUrl: `http://127.0.0.1:${port}`, userAgent: 'CivicLinkTest/1.0' };

    try {
      // Schedule both back-to-back: the second waits in Bottleneck's queue
      // while the first occupies the single concurrency slot until timeout.
      const [slowResult, fastResult] = await Promise.all([
        reverseGeocode(pool, nominatim, slowLat, slowLng),
        reverseGeocode(pool, nominatim, fastLat, fastLng),
      ]);

      expect(slowResult).toBe(`${slowLat}, ${slowLng}`);
      expect(fastResult).toBe('Fast Address');
    } finally {
      localStub.closeAllConnections?.();
      await new Promise((resolve) => localStub.close(resolve));
    }
  }, 15000);

  it('returns 422 for missing lat', async () => {
    const res = await request(app).get('/geo/reverse').query({ lng: -0.1278 });
    expect(res.status).toBe(422);
    expect(res).toSatisfyApiSpec();
  });

  it('returns 422 for missing lng', async () => {
    const res = await request(app).get('/geo/reverse').query({ lat: 51.5 });
    expect(res.status).toBe(422);
    expect(res).toSatisfyApiSpec();
  });
});

// ---------------------------------------------------------------------------
// GET /geo/markers (API)
// ---------------------------------------------------------------------------
describe('GET /geo/markers (API)', () => {
  it('returns markers for non-Rejected reports with known geom', async () => {
    const id1 = randomUUID();
    const id2 = randomUUID();
    const id3 = randomUUID();

    // Report with geom, status Submitted
    await handleReportSubmitted({
      pool,
      envelope: makeEnvelope('report.submitted', {
        reportId: id1,
        citizenId: randomUUID(),
        category: 'Roads',
        title: 'R1',
        latitude: 51.5,
        longitude: -0.1,
        addressText: null,
        createdAt: new Date().toISOString(),
      }),
    });

    // Report with no geom (status_changed only)
    await handleReportStatusChanged({
      pool,
      envelope: makeEnvelope('report.status_changed', {
        reportId: id2,
        fromStatus: 'Submitted',
        toStatus: 'Assigned',
        changedBy: randomUUID(),
        viaAssignment: true,
        note: null,
      }),
    });

    // Report with geom, status Rejected
    await handleReportSubmitted({
      pool,
      envelope: makeEnvelope('report.submitted', {
        reportId: id3,
        citizenId: randomUUID(),
        category: 'Water',
        title: 'R3',
        latitude: 52.0,
        longitude: 0.1,
        addressText: null,
        createdAt: new Date().toISOString(),
      }),
    });
    await handleReportStatusChanged({
      pool,
      envelope: makeEnvelope('report.status_changed', {
        reportId: id3,
        fromStatus: 'Submitted',
        toStatus: 'Rejected',
        changedBy: randomUUID(),
        viaAssignment: false,
        note: 'Duplicate',
      }),
    });

    const res = await request(app).get('/geo/markers');
    expect(res.status).toBe(200);
    expect(res).toSatisfyApiSpec();

    const ids = res.body.markers.map((m) => m.reportId);
    expect(ids).toContain(id1);
    expect(ids).not.toContain(id2); // null geom excluded
    expect(ids).not.toContain(id3); // Rejected excluded
  });

  it('filters by bbox', async () => {
    const londonId = randomUUID();
    const parisId = randomUUID();

    await handleReportSubmitted({
      pool,
      envelope: makeEnvelope('report.submitted', {
        reportId: londonId,
        citizenId: randomUUID(),
        category: 'Roads',
        title: 'L',
        latitude: 51.5074,
        longitude: -0.1278,
        addressText: null,
        createdAt: new Date().toISOString(),
      }),
    });

    await handleReportSubmitted({
      pool,
      envelope: makeEnvelope('report.submitted', {
        reportId: parisId,
        citizenId: randomUUID(),
        category: 'Roads',
        title: 'P',
        latitude: 48.8566,
        longitude: 2.3522,
        addressText: null,
        createdAt: new Date().toISOString(),
      }),
    });

    const res = await request(app).get('/geo/markers').query({ bbox: '-1,51,1,52' }); // London bbox

    expect(res.status).toBe(200);
    const ids = res.body.markers.map((m) => m.reportId);
    expect(ids).toContain(londonId);
    expect(ids).not.toContain(parisId);
    expect(res).toSatisfyApiSpec();
  });

  it('filters by category', async () => {
    const roadsId = randomUUID();
    const waterId = randomUUID();

    for (const [id, cat] of [
      [roadsId, 'Roads'],
      [waterId, 'Water'],
    ]) {
      await handleReportSubmitted({
        pool,
        envelope: makeEnvelope('report.submitted', {
          reportId: id,
          citizenId: randomUUID(),
          category: cat,
          title: cat,
          latitude: 51.5,
          longitude: -0.1,
          addressText: null,
          createdAt: new Date().toISOString(),
        }),
      });
    }

    const res = await request(app).get('/geo/markers').query({ category: 'Roads' });
    expect(res.status).toBe(200);
    const ids = res.body.markers.map((m) => m.reportId);
    expect(ids).toContain(roadsId);
    expect(ids).not.toContain(waterId);
    expect(res).toSatisfyApiSpec();
  });

  it('does not return PII fields', async () => {
    const reportId = randomUUID();
    await handleReportSubmitted({
      pool,
      envelope: makeEnvelope('report.submitted', {
        reportId,
        citizenId: randomUUID(),
        category: 'Roads',
        title: 'T',
        latitude: 51.5,
        longitude: -0.1,
        addressText: null,
        createdAt: new Date().toISOString(),
      }),
    });

    const res = await request(app).get('/geo/markers');
    expect(res.status).toBe(200);
    const marker = res.body.markers.find((m) => m.reportId === reportId);
    expect(marker).toBeDefined();
    expect(marker).not.toHaveProperty('citizenId');
    expect(marker).not.toHaveProperty('addressText');
    expect(marker).toHaveProperty('reportId');
    expect(marker).toHaveProperty('latitude');
    expect(marker).toHaveProperty('longitude');
    expect(marker).toHaveProperty('status');
    expect(marker).toHaveProperty('category', 'Roads');
  });

  it('is public — no auth required', async () => {
    const res = await request(app).get('/geo/markers');
    expect(res.status).toBe(200);
  });

  it('returns 422 for malformed/out-of-range bbox', async () => {
    for (const bbox of ['not-a-bbox', '-200,0,10,10', '10,10,0,0', '1,2,3']) {
      const res = await request(app).get('/geo/markers').query({ bbox });
      expect(res.status).toBe(422);
      expect(res).toSatisfyApiSpec();
    }
  });

  it('validates marker limit and defaults to 500 with max 500', async () => {
    for (const limit of [0, -1, 1.5, 'abc']) {
      const res = await request(app).get('/geo/markers').query({ limit });
      expect(res.status).toBe(422);
      expect(res).toSatisfyApiSpec();
    }

    const overMax = await request(app).get('/geo/markers').query({ limit: 501 });
    expect(overMax.status).toBe(422);
    expect(overMax).toSatisfyApiSpec();

    await pool.query(
      `INSERT INTO report_locations (report_id, geom, category, status)
       SELECT gen_random_uuid(),
              ST_SetSRID(ST_MakePoint(10, 10), 4326)::geography,
              'MarkerLimitTest',
              'Submitted'
       FROM generate_series(1, 505)`
    );

    try {
      const defaultRes = await request(app)
        .get('/geo/markers')
        .query({ category: 'MarkerLimitTest' });
      expect(defaultRes.status).toBe(200);
      expect(defaultRes.body.markers).toHaveLength(500);

      const limitedRes = await request(app)
        .get('/geo/markers')
        .query({ category: 'MarkerLimitTest', limit: 2 });
      expect(limitedRes.status).toBe(200);
      expect(limitedRes.body.markers).toHaveLength(2);
    } finally {
      await pool.query("DELETE FROM report_locations WHERE category = 'MarkerLimitTest'");
    }
  });
});

// ---------------------------------------------------------------------------
// Property 9: Reverse geocoding cache hit consistency
// Feature: civic-link, Property 9: Reverse geocoding cache hit consistency
// Validates: Requirements 10.2, 10.3
// ---------------------------------------------------------------------------
describe('Feature: civic-link, Property 9: Reverse geocoding cache hit consistency', () => {
  /**
   * For any valid (lat, lng), after one successful reverse lookup, calling reverse
   * again returns the same string AND the Nominatim stub is called exactly once total.
   */
  it('cached coordinate returns same string; stub called exactly once', async () => {
    const { reverseGeocode } = require('../src/services/reverse.service');

    await fc.assert(
      fc.asyncProperty(
        fc.float({ min: -90, max: 90, noNaN: true }),
        fc.float({ min: -180, max: 180, noNaN: true }),
        async (lat, lng) => {
          // Reset between iterations
          await pool.query('DELETE FROM geocode_cache');
          nominatimCallCount = 0;
          nominatimStatus = 200;
          nominatimResponseBody = JSON.stringify({ display_name: 'Test Address' });

          const nominatim = { baseUrl: nominatimUrl, userAgent: 'CivicLinkTest/1.0' };

          const first = await reverseGeocode(pool, nominatim, lat, lng);
          const callsAfterFirst = nominatimCallCount;

          const second = await reverseGeocode(pool, nominatim, lat, lng);

          // Both calls return same string
          if (first !== second) return false;
          // Nominatim called exactly once total (second was served from cache)
          if (nominatimCallCount !== callsAfterFirst) return false;

          return true;
        }
      ),
      { numRuns: 100 }
    );
  }, 120000);
});

// ---------------------------------------------------------------------------
// Property 10: Marker data currency
// Feature: civic-link, Property 10: Marker data currency
// Validates: Requirements 9.3, 9.4
// ---------------------------------------------------------------------------
describe('Feature: civic-link, Property 10: Marker data currency', () => {
  /**
   * For any sequence of status_changed events (possibly out of order), the
   * marker shows the status from the event with the latest occurredAt.
   */
  it('marker data equals latest event status and keeps submitted geometry, for any arrival order', async () => {
    const statuses = ['Submitted', 'Assigned', 'InProgress', 'Resolved'];
    const baseTime = new Date('2024-06-01T00:00:00Z').getTime();
    const latitude = 51.5;
    const longitude = -0.1;
    const addressText = '10 Test Street';
    const category = 'Roads';

    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.constantFrom(...statuses), { minLength: 2, maxLength: 6 }),
        fc.uniqueArray(fc.integer({ min: 0, max: 100000 }), {
          minLength: 6,
          maxLength: 6,
        }),
        fc.shuffledSubarray([0, 1, 2, 3, 4, 5, 6], { minLength: 7, maxLength: 7 }),
        async (eventStatuses, offsets, permutation) => {
          // Clean slate
          await pool.query('DELETE FROM report_locations');
          await pool.query('DELETE FROM processed_events');

          const reportId = randomUUID();
          const citizenId = randomUUID();

          // Distinct timestamps guarantee a unique latest event
          const envelopes = eventStatuses.map((toStatus, i) => {
            const ts = new Date(baseTime + offsets[i]).toISOString();
            const data = {
              reportId,
              citizenId,
              fromStatus: 'Submitted',
              toStatus,
              changedBy: randomUUID(),
              viaAssignment: false,
              note: null,
            };
            validate('report.status_changed', data);
            return {
              envelope: makeEnvelope('report.status_changed', data, { occurredAt: ts }),
              occurredAt: ts,
              toStatus,
            };
          });

          // Determine the expected winner — latest occurredAt
          const winner = envelopes.reduce((best, cur) =>
            cur.occurredAt > best.occurredAt ? cur : best
          );

          // Apply all in a deterministic fast-check generated permutation
          const deliveryOrder = permutation.filter((index) => index < envelopes.length);
          for (const index of deliveryOrder) {
            await handleReportStatusChanged({ pool, envelope: envelopes[index].envelope });
          }

          // A report.submitted arriving afterwards fills spatial data and must
          // preserve the already-set status instead of resetting to Submitted.
          const submittedData = {
            reportId,
            citizenId,
            category,
            title: 'Marker test',
            latitude,
            longitude,
            addressText,
            createdAt: new Date(baseTime + 200000).toISOString(),
          };
          validate('report.submitted', submittedData);
          await handleReportSubmitted({
            pool,
            envelope: makeEnvelope('report.submitted', submittedData),
          });

          const { rows: rowResult } = await pool.query(
            `SELECT report_id, status, category, address_text,
                    ST_Y(geom::geometry) AS latitude,
                    ST_X(geom::geometry) AS longitude
             FROM report_locations WHERE report_id = $1`,
            [reportId]
          );

          if (rowResult.length !== 1) return false;
          const row = rowResult[0];
          return (
            row.report_id === reportId &&
            row.status === winner.toStatus &&
            row.category === category &&
            row.address_text === addressText &&
            Math.abs(row.latitude - latitude) < 1e-9 &&
            Math.abs(row.longitude - longitude) < 1e-9
          );
        }
      ),
      { numRuns: 100 }
    );
  }, 120000);
});
