'use strict';

/**
 * Integration, contract, and property tests for the issue-service API and
 * event handlers.
 *
 * Validates: Requirements 5.1–5.8, 6.1–6.6, 7.1, 7.2, 25.2
 */

const http = require('http');
const path = require('path');
const sharp = require('sharp');
const request = require('supertest');
const fc = require('fast-check');
const { v4: uuidv4 } = require('uuid');

const { startPostgres } = require('@civic-link/service-kit/test-utils');
const { makeTestKeys } = require('@civic-link/auth-middleware/test-utils');
const { createAuth } = require('@civic-link/auth-middleware');
const { runMigrations } = require('@civic-link/service-kit');
const { validate } = require('@civic-link/event-contracts');
const { createApp } = require('../src/app');
const {
  handleReportStatusChanged,
  handleReportAssigned,
} = require('../src/services/report-events.service');

const jestOpenAPI = require('jest-openapi').default;
jestOpenAPI(path.resolve(__dirname, '../openapi.yaml'));

jest.mock('../src/services/cloudinary.service', () => ({
  uploadImage: jest.fn(),
  deleteImages: jest.fn(),
  configureCloudinary: jest.fn(),
}));
const { uploadImage, deleteImages } = require('../src/services/cloudinary.service');

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

let pg;
let pool;
let testKeys;
let auth;
let baseApp;
let categoryIds;

function cloudinaryUrl(reportId, variant) {
  return `https://res.cloudinary.com/demo/image/upload/v1/civic-link/reports/${reportId}/${variant}.jpg`;
}

async function makeJpeg(width = 40, height = 30) {
  return sharp({
    create: { width, height, channels: 3, background: { r: 200, g: 30, b: 30 } },
  })
    .jpeg()
    .toBuffer();
}

function makeGifBuffer() {
  return Buffer.concat([Buffer.from([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]), Buffer.alloc(100)]);
}

function makeGeoClient({ validateData, validateError, reverseData, reverseError } = {}) {
  return {
    post: jest.fn(async () => {
      if (validateError) throw validateError;
      return { data: validateData === undefined ? { valid: true } : validateData };
    }),
    get: jest.fn(async () => {
      if (reverseError) throw reverseError;
      return {
        data: reverseData === undefined ? { address: '10 Downing Street, London' } : reverseData,
      };
    }),
  };
}

function buildApp(geoClient, appPool = pool) {
  return createApp({
    pool: appPool,
    auth,
    geoClient,
  });
}

function tokenFor(role, extra = {}) {
  return testKeys.signToken(
    { sub: uuidv4(), role, departmentId: null, ...extra },
    { expiresIn: '1h' }
  );
}

function bearer(token) {
  return { Authorization: `Bearer ${token}` };
}

function multipartRequest(app, token, fields = {}, photo) {
  const merged = {
    title: 'Broken streetlight',
    description: 'The lamp on the corner has been out for a week',
    category: 'Streetlight',
    latitude: '51.5074',
    longitude: '-0.1278',
    ...fields,
  };

  let req = request(app).post('/reports').set(bearer(token));
  for (const [key, value] of Object.entries(merged)) {
    if (value !== undefined) {
      req = req.field(key, String(value));
    }
  }
  if (photo) {
    req = req.attach(
      'photo',
      photo.buffer,
      photo.options || {
        filename: 'photo.jpg',
        contentType: 'image/jpeg',
      }
    );
  }
  return req;
}

async function seedReport(overrides = {}) {
  const {
    id = uuidv4(),
    citizenId = uuidv4(),
    title = 'Seeded report',
    description = 'Seeded description',
    categoryId = categoryIds.Other,
    latitude = 51.5,
    longitude = -0.1,
    addressText = null,
    photoUrl = null,
    thumbUrl = null,
    status = 'Submitted',
    departmentId = null,
    officerId = null,
    statusEventAt = null,
    assignmentEventAt = null,
    createdAt = new Date(),
  } = overrides;

  await pool.query(
    `INSERT INTO reports
       (id, citizen_id, title, description, category_id, latitude, longitude,
        address_text, photo_url, thumb_url, status, department_id, officer_id,
        status_event_at, assignment_event_at, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $16)`,
    [
      id,
      citizenId,
      title,
      description,
      categoryId,
      latitude,
      longitude,
      addressText,
      photoUrl,
      thumbUrl,
      status,
      departmentId,
      officerId,
      statusEventAt,
      assignmentEventAt,
      createdAt,
    ]
  );

  return {
    id,
    citizen_id: citizenId,
    title,
    description,
    category_id: categoryId,
    latitude,
    longitude,
    address_text: addressText,
    photo_url: photoUrl,
    thumb_url: thumbUrl,
    status,
    department_id: departmentId,
    officer_id: officerId,
    status_event_at: statusEventAt,
    assignment_event_at: assignmentEventAt,
    created_at: createdAt,
  };
}

function statusChangedEnvelope(reportId, toStatus, occurredAt, overrides = {}) {
  return {
    eventId: uuidv4(),
    eventType: 'report.status_changed',
    version: 1,
    occurredAt,
    producer: 'workflow-service',
    data: {
      reportId,
      citizenId: uuidv4(),
      fromStatus: 'Submitted',
      toStatus,
      changedBy: uuidv4(),
      note: null,
      viaAssignment: false,
      ...overrides,
    },
  };
}

function assignedEnvelope(
  reportId,
  { citizenId = uuidv4(), departmentId, officerId = null, occurredAt = new Date().toISOString() }
) {
  return {
    eventId: uuidv4(),
    eventType: 'report.assigned',
    version: 1,
    occurredAt,
    producer: 'workflow-service',
    data: {
      reportId,
      citizenId,
      departmentId: departmentId || uuidv4(),
      departmentName: 'Roads',
      officerId,
      assignedBy: uuidv4(),
    },
  };
}

// ---------------------------------------------------------------------------
// Setup / teardown
// ---------------------------------------------------------------------------

beforeAll(async () => {
  pg = await startPostgres();
  pool = pg.pool;
  await runMigrations(pool, path.resolve(__dirname, '../src/migrations'));

  const categories = await pool.query('SELECT id, name FROM categories');
  categoryIds = Object.fromEntries(categories.rows.map((row) => [row.name, row.id]));

  testKeys = makeTestKeys();
  auth = createAuth({ getKey: testKeys.getKey });
  baseApp = buildApp(makeGeoClient());
}, 120000);

afterAll(async () => {
  if (pg) await pg.stop();
}, 30000);

beforeEach(async () => {
  await pool.query('DELETE FROM outbox');
  await pool.query('DELETE FROM processed_events');
  await pool.query('DELETE FROM reports');
  uploadImage.mockReset();
  deleteImages.mockReset();
  uploadImage.mockImplementation(async (_buf, reportId, variant) =>
    cloudinaryUrl(reportId, variant)
  );
  deleteImages.mockResolvedValue(undefined);
});

// ---------------------------------------------------------------------------
// Categories & health
// ---------------------------------------------------------------------------

describe('GET /categories', () => {
  it('200 — returns the six seeded categories without auth', async () => {
    const res = await request(baseApp).get('/categories');

    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(6);
    expect(res.body.map((c) => c.name)).toEqual([
      'Road Damage',
      'Water Interruption',
      'Waste Collection',
      'Streetlight',
      'Drainage',
      'Other',
    ]);
    for (const category of res.body) {
      expect(typeof category.id).toBe('number');
      expect(typeof category.name).toBe('string');
    }
    expect(res).toSatisfyApiSpec();
  });
});

describe('GET /health', () => {
  it('200 — returns status ok', async () => {
    const res = await request(baseApp).get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
    expect(res).toSatisfyApiSpec();
  });
});

describe('GET /docs', () => {
  it('200 — serves the Swagger UI generated from openapi.yaml', async () => {
    const res = await request(baseApp).get('/docs/');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/html/);
    expect(res.text).toMatch(/swagger-ui/);
  });
});

// ---------------------------------------------------------------------------
// POST /reports
// ---------------------------------------------------------------------------

describe('POST /reports', () => {
  it('201 — citizen submits a valid report with a JPEG photo', async () => {
    const geoClient = makeGeoClient();
    const app = buildApp(geoClient);
    const citizenId = uuidv4();
    const token = tokenFor('citizen', { sub: citizenId });
    const jpeg = await makeJpeg();

    const res = await multipartRequest(app, token, {}, { buffer: jpeg });

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      citizen_id: citizenId,
      title: 'Broken streetlight',
      description: 'The lamp on the corner has been out for a week',
      category_id: categoryIds.Streetlight,
      category: 'Streetlight',
      latitude: 51.5074,
      longitude: -0.1278,
      address_text: '10 Downing Street, London',
      status: 'Submitted',
      department_id: null,
      officer_id: null,
    });
    expect(res.body.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(typeof res.body.latitude).toBe('number');
    expect(typeof res.body.longitude).toBe('number');
    expect(res).toSatisfyApiSpec();

    // Geo calls use the supplied coordinates
    expect(geoClient.post).toHaveBeenCalledWith('/geo/validate', {
      latitude: 51.5074,
      longitude: -0.1278,
    });
    expect(geoClient.get).toHaveBeenCalledWith('/geo/reverse', {
      params: { lat: 51.5074, lng: -0.1278 },
    });

    // Report persisted with numeric coordinates and category FK
    const { rows } = await pool.query('SELECT * FROM reports WHERE id = $1', [res.body.id]);
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe('Submitted');

    // Cloudinary URLs are stored and exposed; no local paths are persisted
    expect(res.body.photo_url).toBe(cloudinaryUrl(res.body.id, 'original'));
    expect(res.body.thumb_url).toBe(cloudinaryUrl(res.body.id, 'thumb'));
    expect(res.body.photo_path).toBeUndefined();
    expect(rows[0].photo_url).toBe(cloudinaryUrl(res.body.id, 'original'));
    expect(rows[0].thumb_url).toBe(cloudinaryUrl(res.body.id, 'thumb'));
    expect(rows[0].photo_path).toBeUndefined();
    expect(uploadImage).toHaveBeenCalledTimes(2);
    const originalCall = uploadImage.mock.calls.find((call) => call[2] === 'original');
    const thumbCall = uploadImage.mock.calls.find((call) => call[2] === 'thumb');
    expect(originalCall[1]).toBe(res.body.id);
    expect(thumbCall[1]).toBe(res.body.id);
    const originalMeta = await sharp(originalCall[0]).metadata();
    expect(originalMeta.width).toBe(40);
    expect(originalMeta.height).toBe(30);
    const thumbMeta = await sharp(thumbCall[0]).metadata();
    expect(thumbMeta.width).toBe(200);
    expect(thumbMeta.height).toBe(200);
    expect(deleteImages).not.toHaveBeenCalled();

    // Outbox row written in the same transaction and payload matches schema
    const outbox = await pool.query('SELECT routing_key, payload FROM outbox');
    expect(outbox.rows).toHaveLength(1);
    expect(outbox.rows[0].routing_key).toBe('report.submitted');
    const payload = outbox.rows[0].payload;
    expect(payload.eventType).toBe('report.submitted');
    expect(payload.data).toMatchObject({
      reportId: res.body.id,
      citizenId,
      category: 'Streetlight',
      title: 'Broken streetlight',
      latitude: 51.5074,
      longitude: -0.1278,
      addressText: '10 Downing Street, London',
    });
    expect(() => validate('report.submitted', payload.data)).not.toThrow();
  });

  it('201 — citizen submits a report with a PNG photo', async () => {
    const geoClient = makeGeoClient();
    const app = buildApp(geoClient);
    const citizenId = uuidv4();
    const token = tokenFor('citizen', { sub: citizenId });
    const png = await sharp({
      create: { width: 40, height: 30, channels: 3, background: { r: 0, g: 0, b: 255 } },
    })
      .png()
      .toBuffer();

    const res = await multipartRequest(
      app,
      token,
      {},
      { buffer: png, options: { filename: 'photo.png', contentType: 'image/png' } }
    );

    expect(res.status).toBe(201);
    expect(res.body.citizen_id).toBe(citizenId);
    expect(res.body.photo_url).toBe(cloudinaryUrl(res.body.id, 'original'));
    expect(res.body.thumb_url).toBe(cloudinaryUrl(res.body.id, 'thumb'));
    expect(res.body.photo_path).toBeUndefined();
    const { rows } = await pool.query('SELECT photo_url, thumb_url FROM reports WHERE id = $1', [
      res.body.id,
    ]);
    expect(rows[0].photo_url).toBe(cloudinaryUrl(res.body.id, 'original'));
    expect(rows[0].thumb_url).toBe(cloudinaryUrl(res.body.id, 'thumb'));
    const thumbCall = uploadImage.mock.calls.find((call) => call[2] === 'thumb');
    const thumbMeta = await sharp(thumbCall[0]).metadata();
    expect(thumbMeta.width).toBe(200);
    expect(thumbMeta.height).toBe(200);
    expect(res).toSatisfyApiSpec();
  });

  it('201 — works without a photo and without reverse-geocode address', async () => {
    const geoClient = makeGeoClient({ reverseError: new Error('reverse failed') });
    const app = buildApp(geoClient);
    const token = tokenFor('citizen');

    const res = await multipartRequest(app, token);

    expect(res.status).toBe(201);
    expect(res.body.photo_url).toBeNull();
    expect(res.body.thumb_url).toBeNull();
    expect(res.body.photo_path).toBeUndefined();
    expect(uploadImage).not.toHaveBeenCalled();
    expect(res.body.address_text).toBeNull();
    expect(res).toSatisfyApiSpec();

    const outbox = await pool.query('SELECT payload FROM outbox');
    expect(outbox.rows[0].payload.data.addressText).toBeNull();
  });

  it('201 — accepts plain-string and addressText reverse-geocode responses', async () => {
    const cases = [
      ['Plain string address', 'Plain string address'],
      [{ addressText: 'Address text field' }, 'Address text field'],
    ];

    for (const [reverseData, expected] of cases) {
      const app = buildApp(makeGeoClient({ reverseData }));
      const token = tokenFor('citizen');

      const res = await multipartRequest(app, token);

      expect(res.status).toBe(201);
      expect(res.body.address_text).toBe(expected);
      expect(res).toSatisfyApiSpec();
    }
  });

  it('401 — missing token', async () => {
    const geoClient = makeGeoClient();
    const app = buildApp(geoClient);

    const res = await request(app).post('/reports').field('title', 'Test');

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('MISSING_TOKEN');
    expect(geoClient.post).not.toHaveBeenCalled();
    expect(res).toSatisfyApiSpec();
  });

  it('403 — officer cannot submit a report', async () => {
    const geoClient = makeGeoClient();
    const app = buildApp(geoClient);
    const token = tokenFor('officer', { departmentId: uuidv4() });

    const res = await multipartRequest(app, token);

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
    expect(geoClient.post).not.toHaveBeenCalled();
    expect(res).toSatisfyApiSpec();
  });

  it('403 — admin cannot submit a report', async () => {
    const app = buildApp(makeGeoClient());
    const token = tokenFor('admin');

    const res = await multipartRequest(app, token);

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
    expect(res).toSatisfyApiSpec();
  });

  it('400 — wrong Content-Type (JSON instead of multipart)', async () => {
    const geoClient = makeGeoClient();
    const app = buildApp(geoClient);
    const token = tokenFor('citizen');

    const res = await request(app).post('/reports').set(bearer(token)).send({
      title: 'Test',
      description: 'Test description',
      category: 'Other',
      latitude: 51.5,
      longitude: -0.1,
    });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('MALFORMED_REQUEST');
    expect(geoClient.post).not.toHaveBeenCalled();
    expect(res).toSatisfyApiSpec();
  });

  it('400 — multipart body without a boundary is malformed', async () => {
    const geoClient = makeGeoClient();
    const app = buildApp(geoClient);
    const token = tokenFor('citizen');

    const res = await request(app)
      .post('/reports')
      .set(bearer(token))
      .set('Content-Type', 'multipart/form-data')
      .send('not a valid multipart body');

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('MALFORMED_REQUEST');
    expect(geoClient.post).not.toHaveBeenCalled();
    expect(res).toSatisfyApiSpec();
  });

  it('400 — truncated multipart body is malformed', async () => {
    const geoClient = makeGeoClient();
    const app = buildApp(geoClient);
    const token = tokenFor('citizen');

    const res = await request(app)
      .post('/reports')
      .set(bearer(token))
      .set('Content-Type', 'multipart/form-data; boundary=abc')
      .send('--abc\r\nContent-Disposition: form-data; name="title"\r\n\r\nhi');

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('MALFORMED_REQUEST');
    expect(geoClient.post).not.toHaveBeenCalled();
    expect(res).toSatisfyApiSpec();
  });

  it.each([
    ['missing title', { title: undefined }],
    ['missing description', { description: undefined }],
    ['missing category', { category: undefined }],
    ['missing latitude', { latitude: undefined }],
    ['missing longitude', { longitude: undefined }],
    ['non-numeric latitude', { latitude: 'not-a-number' }],
    ['empty latitude', { latitude: '' }],
    ['non-numeric longitude', { longitude: 'abc' }],
    ['blank title', { title: '   ' }],
    ['unknown category', { category: 'Not A Category' }],
  ])('422 — validation failure: %s', async (_label, overrides) => {
    const geoClient = makeGeoClient();
    const app = buildApp(geoClient);
    const token = tokenFor('citizen');

    const res = await multipartRequest(app, token, overrides);

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBeDefined();
    if (overrides.category === 'Not A Category') {
      expect(geoClient.post).not.toHaveBeenCalled();
    }
    expect(res).toSatisfyApiSpec();

    const { rows } = await pool.query('SELECT COUNT(*)::int AS count FROM reports');
    expect(rows[0].count).toBe(0);
  });

  it('422 — geo returns valid:false (outside service area)', async () => {
    const geoClient = makeGeoClient({
      validateData: { valid: false, reason: 'outside service area' },
    });
    const app = buildApp(geoClient);
    const token = tokenFor('citizen');
    const jpeg = await makeJpeg();

    const res = await multipartRequest(app, token, {}, { buffer: jpeg });

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('INVALID_COORDINATES');
    expect(res.body.error.message).toContain('outside service area');
    expect(res).toSatisfyApiSpec();

    const reports = await pool.query('SELECT COUNT(*)::int AS count FROM reports');
    const outbox = await pool.query('SELECT COUNT(*)::int AS count FROM outbox');
    expect(reports.rows[0].count).toBe(0);
    expect(outbox.rows[0].count).toBe(0);
    // Rejected reports must not upload photos
    expect(uploadImage).not.toHaveBeenCalled();
  });

  it.each(['ECONNABORTED', 'ECONNREFUSED', 'ETIMEDOUT'])(
    '503 — geo validate unavailable (%s)',
    async (code) => {
      const geoClient = makeGeoClient({
        validateError: Object.assign(new Error('geo down'), { code }),
      });
      const app = buildApp(geoClient);
      const token = tokenFor('citizen');

      const res = await multipartRequest(app, token);

      expect(res.status).toBe(503);
      expect(res.body.error.code).toBe('GEO_UNAVAILABLE');
      expect(res).toSatisfyApiSpec();

      const reports = await pool.query('SELECT COUNT(*)::int AS count FROM reports');
      expect(reports.rows[0].count).toBe(0);
    }
  );

  it('503 — geo validate timeout through the real httpClient returns GEO_UNAVAILABLE', async () => {
    const { httpClient } = require('@civic-link/service-kit');
    const stub = http.createServer((_req, _res) => {
      // Deliberately never respond, forcing the client timeout.
    });
    await new Promise((resolve) => stub.listen(0, '127.0.0.1', resolve));
    const { port } = stub.address();
    const app = buildApp(httpClient({ baseURL: `http://127.0.0.1:${port}`, timeoutMs: 2000 }));
    const token = tokenFor('citizen');

    try {
      const startedAt = Date.now();
      const res = await multipartRequest(app, token);
      const elapsed = Date.now() - startedAt;

      expect(res.status).toBe(503);
      expect(res.body.error.code).toBe('GEO_UNAVAILABLE');
      expect(res).toSatisfyApiSpec();
      expect(elapsed).toBeGreaterThanOrEqual(1900);

      const reports = await pool.query('SELECT COUNT(*)::int AS count FROM reports');
      expect(reports.rows[0].count).toBe(0);
    } finally {
      stub.closeAllConnections();
      await new Promise((resolve) => stub.close(resolve));
    }
  }, 15000);

  it('201 — reverse-geocode timeout yields a null addressText', async () => {
    const { httpClient } = require('@civic-link/service-kit');
    const stub = http.createServer((req, res) => {
      if (req.method === 'POST' && req.url === '/geo/validate') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ valid: true }));
        return;
      }
      // Never respond to /geo/reverse, forcing the client timeout.
    });
    await new Promise((resolve) => stub.listen(0, '127.0.0.1', resolve));
    const { port } = stub.address();
    const app = buildApp(httpClient({ baseURL: `http://127.0.0.1:${port}`, timeoutMs: 2000 }));
    const token = tokenFor('citizen');

    try {
      const res = await multipartRequest(app, token);

      expect(res.status).toBe(201);
      expect(res.body.address_text).toBeNull();
      expect(res).toSatisfyApiSpec();

      const outbox = await pool.query('SELECT payload FROM outbox');
      expect(outbox.rows[0].payload.data.addressText).toBeNull();
    } finally {
      stub.closeAllConnections();
      await new Promise((resolve) => stub.close(resolve));
    }
  }, 15000);

  it('422 — GIF photo rejected by magic-byte validation before geo call', async () => {
    const geoClient = makeGeoClient();
    const app = buildApp(geoClient);
    const token = tokenFor('citizen');

    const res = await multipartRequest(
      app,
      token,
      {},
      {
        buffer: makeGifBuffer(),
        options: { filename: 'photo.gif', contentType: 'image/gif' },
      }
    );

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('INVALID_FILE_TYPE');
    expect(geoClient.post).not.toHaveBeenCalled();
    expect(res).toSatisfyApiSpec();
  });

  it('422 — corrupt image with JPEG magic bytes fails processing without persisting', async () => {
    const app = buildApp(makeGeoClient());
    const token = tokenFor('citizen');
    const corrupt = Buffer.concat([
      Buffer.from([0xff, 0xd8, 0xff]),
      Buffer.from('this is not a decodable jpeg'),
    ]);

    const res = await multipartRequest(app, token, {}, { buffer: corrupt });

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('INVALID_IMAGE');
    expect(res).toSatisfyApiSpec();

    const reports = await pool.query('SELECT COUNT(*)::int AS count FROM reports');
    expect(reports.rows[0].count).toBe(0);
    expect(uploadImage).not.toHaveBeenCalled();
    expect(deleteImages).not.toHaveBeenCalled();
  });

  it('502 — returns PHOTO_STORAGE_ERROR and persists nothing when Cloudinary upload fails', async () => {
    uploadImage.mockImplementation(async (_buf, reportId, variant) => {
      if (variant === 'thumb') throw new Error('Cloudinary unavailable');
      return cloudinaryUrl(reportId, variant);
    });
    const app = buildApp(makeGeoClient());
    const token = tokenFor('citizen');
    const jpeg = await makeJpeg();

    const res = await multipartRequest(app, token, {}, { buffer: jpeg });

    expect(res.status).toBe(502);
    expect(res.body).toEqual({
      error: { code: 'PHOTO_STORAGE_ERROR', message: 'Photo storage is unavailable' },
    });
    expect(res).toSatisfyApiSpec();
    const reportId = uploadImage.mock.calls[0][1];
    expect(deleteImages).toHaveBeenCalledTimes(1);
    expect(deleteImages).toHaveBeenCalledWith(reportId);
    const reports = await pool.query('SELECT COUNT(*)::int AS count FROM reports');
    expect(reports.rows[0].count).toBe(0);
    const outbox = await pool.query('SELECT COUNT(*)::int AS count FROM outbox');
    expect(outbox.rows[0].count).toBe(0);
  });

  it('deletes uploaded Cloudinary assets when the DB transaction fails', async () => {
    const realPool = pool;
    const failingPool = {
      query: (...args) => realPool.query(...args),
      connect: async () => ({
        query: async (sql) => {
          if (sql === 'BEGIN' || sql === 'ROLLBACK' || sql === 'COMMIT') return { rows: [] };
          if (sql.includes('INSERT INTO reports')) throw new Error('simulated insert failure');
          return { rows: [] };
        },
        release: () => {},
      }),
    };
    const app = buildApp(makeGeoClient(), failingPool);
    const token = tokenFor('citizen');
    const jpeg = await makeJpeg();

    const res = await multipartRequest(app, token, {}, { buffer: jpeg });

    expect(res.status).toBe(500);
    const reportId = uploadImage.mock.calls[0][1];
    expect(deleteImages).toHaveBeenCalledTimes(1);
    expect(deleteImages).toHaveBeenCalledWith(reportId);
    const reports = await realPool.query('SELECT COUNT(*)::int AS count FROM reports');
    const outbox = await realPool.query('SELECT COUNT(*)::int AS count FROM outbox');
    expect(reports.rows[0].count).toBe(0);
    expect(outbox.rows[0].count).toBe(0);
  });

  it('deletes uploaded Cloudinary assets when acquiring a DB client fails', async () => {
    const failingPool = {
      query: (...args) => pool.query(...args),
      connect: async () => {
        throw new Error('connection refused');
      },
    };
    const app = buildApp(makeGeoClient(), failingPool);
    const token = tokenFor('citizen');
    const jpeg = await makeJpeg();

    const res = await multipartRequest(app, token, {}, { buffer: jpeg });

    expect(res.status).toBe(500);
    const reportId = uploadImage.mock.calls[0][1];
    expect(deleteImages).toHaveBeenCalledTimes(1);
    expect(deleteImages).toHaveBeenCalledWith(reportId);
    const reports = await pool.query('SELECT COUNT(*)::int AS count FROM reports');
    const outbox = await pool.query('SELECT COUNT(*)::int AS count FROM outbox');
    expect(reports.rows[0].count).toBe(0);
    expect(outbox.rows[0].count).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// GET /reports
// ---------------------------------------------------------------------------

describe('GET /reports', () => {
  let citizenA;
  let citizenB;
  let deptX;
  let deptY;
  let reportA1;
  let reportA2;
  let reportB1;
  let reportX1;
  let reportY1;
  let reportUnassigned;

  beforeEach(async () => {
    citizenA = uuidv4();
    citizenB = uuidv4();
    deptX = uuidv4();
    deptY = uuidv4();

    const base = new Date('2026-01-10T10:00:00.000Z');
    reportA1 = await seedReport({
      citizenId: citizenA,
      categoryId: categoryIds['Road Damage'],
      title: 'A1',
      createdAt: new Date(base.getTime() + 1000),
    });
    reportA2 = await seedReport({
      citizenId: citizenA,
      categoryId: categoryIds.Streetlight,
      title: 'A2',
      status: 'Assigned',
      departmentId: deptX,
      createdAt: new Date(base.getTime() + 2000),
    });
    reportB1 = await seedReport({
      citizenId: citizenB,
      categoryId: categoryIds.Other,
      title: 'B1',
      createdAt: new Date(base.getTime() + 3000),
    });
    reportX1 = await seedReport({
      citizenId: citizenB,
      categoryId: categoryIds['Road Damage'],
      title: 'X1',
      status: 'InProgress',
      departmentId: deptX,
      createdAt: new Date(base.getTime() + 4000),
    });
    reportY1 = await seedReport({
      citizenId: citizenB,
      categoryId: categoryIds['Water Interruption'],
      title: 'Y1',
      status: 'Resolved',
      departmentId: deptY,
      createdAt: new Date(base.getTime() + 5000),
    });
    reportUnassigned = await seedReport({
      citizenId: citizenA,
      categoryId: categoryIds.Other,
      title: 'Unassigned',
      createdAt: new Date(base.getTime() + 6000),
    });
  });

  it('200 — citizen sees only own reports', async () => {
    const token = tokenFor('citizen', { sub: citizenA });
    const res = await request(baseApp).get('/reports').set(bearer(token));

    expect(res.status).toBe(200);
    expect(res.body.total).toBe(3);
    expect(res.body.page).toBe(1);
    expect(res.body.limit).toBe(20);
    expect(res.body.data.map((r) => r.id).sort()).toEqual(
      [reportA1.id, reportA2.id, reportUnassigned.id].sort()
    );
    expect(res.body.data.every((r) => r.citizen_id === citizenA)).toBe(true);
    expect(res).toSatisfyApiSpec();
  });

  it('200 — officer sees only reports in the JWT departmentId', async () => {
    const token = tokenFor('officer', { departmentId: deptX });
    const res = await request(baseApp).get('/reports').set(bearer(token));

    expect(res.status).toBe(200);
    expect(res.body.total).toBe(2);
    expect(res.body.data.map((r) => r.id).sort()).toEqual([reportA2.id, reportX1.id].sort());
    expect(res).toSatisfyApiSpec();
  });

  it('200 — officer with no departmentId sees no reports', async () => {
    const token = tokenFor('officer', { departmentId: null });
    const res = await request(baseApp).get('/reports').set(bearer(token));

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([]);
    expect(res.body.total).toBe(0);
  });

  it('200 — admin sees all reports', async () => {
    const token = tokenFor('admin');
    const res = await request(baseApp).get('/reports').set(bearer(token));

    expect(res.status).toBe(200);
    expect(res.body.total).toBe(6);
    expect(res.body.data).toHaveLength(6);
    expect(res).toSatisfyApiSpec();
  });

  it('200 — unknown role sees no reports (default deny)', async () => {
    const token = tokenFor('guest');
    const res = await request(baseApp).get('/reports').set(bearer(token));

    expect(res.status).toBe(200);
    expect(res.body.total).toBe(0);
    expect(res.body.data).toEqual([]);
    expect(res).toSatisfyApiSpec();
  });

  it('200 — filters by status, category, and from/to', async () => {
    const admin = tokenFor('admin');

    const byStatus = await request(baseApp)
      .get('/reports')
      .query({ status: 'Assigned' })
      .set(bearer(admin));
    expect(byStatus.status).toBe(200);
    expect(byStatus.body.data.map((r) => r.id)).toEqual([reportA2.id]);

    const byCategory = await request(baseApp)
      .get('/reports')
      .query({ category: 'Road Damage' })
      .set(bearer(admin));
    expect(byCategory.body.data.map((r) => r.id).sort()).toEqual([reportA1.id, reportX1.id].sort());

    const from = new Date('2026-01-10T10:00:03.000Z').toISOString();
    const to = new Date('2026-01-10T10:00:04.500Z').toISOString();
    const byRange = await request(baseApp).get('/reports').query({ from, to }).set(bearer(admin));
    expect(byRange.body.data.map((r) => r.id).sort()).toEqual([reportB1.id, reportX1.id].sort());

    const combined = await request(baseApp)
      .get('/reports')
      .query({ status: 'InProgress', category: 'Road Damage' })
      .set(bearer(admin));
    expect(combined.body.data.map((r) => r.id)).toEqual([reportX1.id]);

    const unknownCategory = await request(baseApp)
      .get('/reports')
      .query({ category: 'Unknown' })
      .set(bearer(admin));
    expect(unknownCategory.body.data).toEqual([]);
    expect(unknownCategory.body.total).toBe(0);
  });

  it('200 — pagination uses page/limit and orders newest first', async () => {
    const admin = tokenFor('admin');
    const page1 = await request(baseApp)
      .get('/reports')
      .query({ page: 1, limit: 2 })
      .set(bearer(admin));
    const page2 = await request(baseApp)
      .get('/reports')
      .query({ page: 2, limit: 2 })
      .set(bearer(admin));
    const page4 = await request(baseApp)
      .get('/reports')
      .query({ page: 4, limit: 2 })
      .set(bearer(admin));

    expect(page1.body.total).toBe(6);
    expect(page1.body.page).toBe(1);
    expect(page1.body.limit).toBe(2);
    expect(page1.body.data.map((r) => r.id)).toEqual([reportUnassigned.id, reportY1.id]);
    expect(page2.body.data.map((r) => r.id)).toEqual([reportX1.id, reportB1.id]);
    expect(page4.body.data).toEqual([]);
    expect(page4.body.total).toBe(6);
    expect(page1).toSatisfyApiSpec();
  });

  it.each([
    ['invalid status', { status: 'Bogus' }],
    ['limit over 100', { limit: 101 }],
    ['limit zero', { limit: 0 }],
    ['page zero', { page: 0 }],
    ['page over maximum', { page: 1000001 }],
    ['non-numeric page', { page: 'abc' }],
    ['invalid from date', { from: 'not-a-date' }],
  ])('422 — invalid query: %s', async (_label, query) => {
    const res = await request(baseApp)
      .get('/reports')
      .query(query)
      .set(bearer(tokenFor('admin')));

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res).toSatisfyApiSpec();
  });

  it('401 — missing token', async () => {
    const res = await request(baseApp).get('/reports');
    expect(res.status).toBe(401);
    expect(res).toSatisfyApiSpec();
  });

  it('Feature: civic-link, Property 6: Role-scoped report visibility', async () => {
    const all = [reportA1, reportA2, reportB1, reportX1, reportY1, reportUnassigned];
    const strangerId = uuidv4();
    const strangerDept = uuidv4();

    const expectedIds = (role, sub, departmentId) => {
      if (role === 'admin') return all.map((r) => r.id).sort();
      if (role === 'citizen') {
        return all
          .filter((r) => r.citizen_id === sub)
          .map((r) => r.id)
          .sort();
      }
      if (!departmentId) return [];
      return all
        .filter((r) => r.department_id === departmentId)
        .map((r) => r.id)
        .sort();
    };

    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom('citizen', 'officer', 'admin'),
        fc.constantFrom(citizenA, citizenB, strangerId),
        fc.constantFrom(null, deptX, deptY, strangerDept),
        async (role, sub, departmentId) => {
          const token = tokenFor(role, { sub, departmentId });
          const res = await request(baseApp)
            .get('/reports')
            .query({ limit: 100 })
            .set(bearer(token));

          expect(res.status).toBe(200);
          const actual = res.body.data.map((r) => r.id).sort();
          const expected = expectedIds(role, sub, departmentId);
          expect(actual).toEqual(expected);
          expect(res.body.total).toBe(expected.length);
        }
      ),
      { numRuns: 100 }
    );
  }, 180000);
});

// ---------------------------------------------------------------------------
// GET /reports/:id
// ---------------------------------------------------------------------------

describe('GET /reports/:id', () => {
  let ownerId;
  let deptId;
  let report;

  beforeEach(async () => {
    ownerId = uuidv4();
    deptId = uuidv4();
    report = await seedReport({ citizenId: ownerId, departmentId: deptId });
  });

  it('200 — owner citizen can view own report', async () => {
    const res = await request(baseApp)
      .get(`/reports/${report.id}`)
      .set(bearer(tokenFor('citizen', { sub: ownerId })));

    expect(res.status).toBe(200);
    expect(res.body.id).toBe(report.id);
    expect(res.body.category).toBe('Other');
    expect(res).toSatisfyApiSpec();
  });

  it('200 — officer in the report department can view it', async () => {
    const res = await request(baseApp)
      .get(`/reports/${report.id}`)
      .set(bearer(tokenFor('officer', { departmentId: deptId })));

    expect(res.status).toBe(200);
    expect(res).toSatisfyApiSpec();
  });

  it('200 — admin can view any report', async () => {
    const res = await request(baseApp)
      .get(`/reports/${report.id}`)
      .set(bearer(tokenFor('admin')));

    expect(res.status).toBe(200);
    expect(res).toSatisfyApiSpec();
  });

  it('404 — non-owner citizen (existence not leaked)', async () => {
    const res = await request(baseApp)
      .get(`/reports/${report.id}`)
      .set(bearer(tokenFor('citizen')));

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
    expect(res).toSatisfyApiSpec();
  });

  it('404 — officer from another department', async () => {
    const res = await request(baseApp)
      .get(`/reports/${report.id}`)
      .set(bearer(tokenFor('officer', { departmentId: uuidv4() })));

    expect(res.status).toBe(404);
    expect(res).toSatisfyApiSpec();
  });

  it('404 — officer with null departmentId does not match unassigned report', async () => {
    const unassigned = await seedReport({ citizenId: ownerId, departmentId: null });
    const res = await request(baseApp)
      .get(`/reports/${unassigned.id}`)
      .set(bearer(tokenFor('officer', { departmentId: null })));

    expect(res.status).toBe(404);
    expect(res).toSatisfyApiSpec();
  });

  it('404 — unknown report id', async () => {
    const res = await request(baseApp)
      .get(`/reports/${uuidv4()}`)
      .set(bearer(tokenFor('admin')));

    expect(res.status).toBe(404);
    expect(res).toSatisfyApiSpec();
  });

  it('404 — malformed report id does not produce 500', async () => {
    const res = await request(baseApp)
      .get('/reports/not-a-uuid')
      .set(bearer(tokenFor('admin')));

    expect(res.status).toBe(404);
    expect(res).toSatisfyApiSpec();
  });

  it('404 — unknown role cannot view the report', async () => {
    const res = await request(baseApp)
      .get(`/reports/${report.id}`)
      .set(bearer(tokenFor('guest')));

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
    expect(res).toSatisfyApiSpec();
  });

  it('401 — missing token', async () => {
    const res = await request(baseApp).get(`/reports/${report.id}`);
    expect(res.status).toBe(401);
    expect(res).toSatisfyApiSpec();
  });
});

// ---------------------------------------------------------------------------
// GET /reports/:id/photo
// ---------------------------------------------------------------------------

describe('GET /reports/:id/photo', () => {
  let ownerId;
  let deptId;
  let report;

  beforeEach(async () => {
    ownerId = uuidv4();
    deptId = uuidv4();
    const jpeg = await makeJpeg(400, 300);
    const app = buildApp(makeGeoClient());
    const created = await multipartRequest(
      app,
      tokenFor('citizen', { sub: ownerId }),
      {},
      { buffer: jpeg }
    );
    expect(created.status).toBe(201);
    report = created.body;
    expect(report.photo_url).toBe(cloudinaryUrl(report.id, 'original'));
    expect(report.thumb_url).toBe(cloudinaryUrl(report.id, 'thumb'));
    expect(report.photo_path).toBeUndefined();

    // Assign report to a department for officer visibility tests
    await pool.query('UPDATE reports SET department_id = $1 WHERE id = $2', [deptId, report.id]);
  });

  it('302 — owner is redirected to the Cloudinary original by default', async () => {
    const res = await request(baseApp)
      .get(`/reports/${report.id}/photo`)
      .redirects(0)
      .set(bearer(tokenFor('citizen', { sub: ownerId })));

    expect(res.status).toBe(302);
    expect(res.headers.location).toBe(report.photo_url);
    expect(res).toSatisfyApiSpec();
  });

  it('302 — ?size=thumb redirects to the Cloudinary thumbnail', async () => {
    const res = await request(baseApp)
      .get(`/reports/${report.id}/photo`)
      .query({ size: 'thumb' })
      .redirects(0)
      .set(bearer(tokenFor('citizen', { sub: ownerId })));

    expect(res.status).toBe(302);
    expect(res.headers.location).toBe(report.thumb_url);
    expect(res).toSatisfyApiSpec();
  });

  it('302 — ?size=thumb falls back to the original when thumb_url is missing', async () => {
    const seeded = await seedReport({
      citizenId: ownerId,
      photoUrl: cloudinaryUrl(uuidv4(), 'original'),
      thumbUrl: null,
    });
    const res = await request(baseApp)
      .get(`/reports/${seeded.id}/photo`)
      .query({ size: 'thumb' })
      .redirects(0)
      .set(bearer(tokenFor('citizen', { sub: ownerId })));

    expect(res.status).toBe(302);
    expect(res.headers.location).toBe(seeded.photo_url);
  });

  it.each(['original', 'large', ''])('422 — unsupported photo size query: %p', async (size) => {
    const res = await request(baseApp)
      .get(`/reports/${report.id}/photo`)
      .query({ size })
      .set(bearer(tokenFor('citizen', { sub: ownerId })));

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res).toSatisfyApiSpec();
  });

  it('302 — admin and officer in department are redirected', async () => {
    const asAdmin = await request(baseApp)
      .get(`/reports/${report.id}/photo`)
      .redirects(0)
      .set(bearer(tokenFor('admin')));
    expect(asAdmin.status).toBe(302);
    expect(asAdmin.headers.location).toBe(report.photo_url);

    const asOfficer = await request(baseApp)
      .get(`/reports/${report.id}/photo`)
      .redirects(0)
      .set(bearer(tokenFor('officer', { departmentId: deptId })));
    expect(asOfficer.status).toBe(302);
    expect(asOfficer.headers.location).toBe(report.photo_url);
  });

  it('404 — non-owner citizen', async () => {
    const res = await request(baseApp)
      .get(`/reports/${report.id}/photo`)
      .set(bearer(tokenFor('citizen')));

    expect(res.status).toBe(404);
    expect(res).toSatisfyApiSpec();
  });

  it('404 — officer from another department', async () => {
    const res = await request(baseApp)
      .get(`/reports/${report.id}/photo`)
      .set(bearer(tokenFor('officer', { departmentId: uuidv4() })));

    expect(res.status).toBe(404);
    expect(res).toSatisfyApiSpec();
  });

  it('404 — unknown role cannot view the photo', async () => {
    const res = await request(baseApp)
      .get(`/reports/${report.id}/photo`)
      .set(bearer(tokenFor('guest')));

    expect(res.status).toBe(404);
    expect(res).toSatisfyApiSpec();
  });

  it('404 — report has no photo', async () => {
    const noPhoto = await seedReport({ citizenId: ownerId });
    const res = await request(baseApp)
      .get(`/reports/${noPhoto.id}/photo`)
      .set(bearer(tokenFor('citizen', { sub: ownerId })));

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NO_PHOTO');
    expect(res).toSatisfyApiSpec();
  });

  it('404 — unknown report or malformed id', async () => {
    const unknown = await request(baseApp)
      .get(`/reports/${uuidv4()}/photo`)
      .set(bearer(tokenFor('admin')));
    expect(unknown.status).toBe(404);

    const malformed = await request(baseApp)
      .get('/reports/not-a-uuid/photo')
      .set(bearer(tokenFor('admin')));
    expect(malformed.status).toBe(404);
    expect(malformed).toSatisfyApiSpec();
  });

  it('401 — missing token', async () => {
    const res = await request(baseApp).get(`/reports/${report.id}/photo`);
    expect(res.status).toBe(401);
    expect(res).toSatisfyApiSpec();
  });
});

// ---------------------------------------------------------------------------
// Event handlers — report.status_changed
// ---------------------------------------------------------------------------

describe('report.status_changed handler', () => {
  it('updates status and status_event_at for a newer event and is idempotent', async () => {
    const report = await seedReport();
    const occurredAt = new Date().toISOString();
    const envelope = statusChangedEnvelope(report.id, 'Assigned', occurredAt);

    const first = await handleReportStatusChanged({ pool, envelope });
    expect(first).toEqual({ result: 'processed', updated: true });

    const afterFirst = await pool.query('SELECT * FROM reports WHERE id = $1', [report.id]);
    expect(afterFirst.rows[0].status).toBe('Assigned');
    expect(new Date(afterFirst.rows[0].status_event_at).toISOString()).toBe(occurredAt);

    // Same event delivered again → duplicate, no second update
    const second = await handleReportStatusChanged({ pool, envelope });
    expect(second).toEqual({ result: 'duplicate', updated: false });

    const afterSecond = await pool.query('SELECT * FROM reports WHERE id = $1', [report.id]);
    expect(afterSecond.rows[0].status).toBe('Assigned');
    expect(new Date(afterSecond.rows[0].status_event_at).toISOString()).toBe(occurredAt);

    const processed = await pool.query('SELECT COUNT(*)::int AS count FROM processed_events');
    expect(processed.rows[0].count).toBe(1);
  });

  it('stale event does not overwrite a newer stored status', async () => {
    const newerAt = new Date();
    const report = await seedReport({
      status: 'InProgress',
      statusEventAt: newerAt,
    });
    const olderAt = new Date(newerAt.getTime() - 60000).toISOString();
    const envelope = statusChangedEnvelope(report.id, 'Assigned', olderAt, {
      fromStatus: 'InProgress',
    });

    const outcome = await handleReportStatusChanged({ pool, envelope });

    expect(outcome).toEqual({ result: 'processed', updated: false });

    const { rows } = await pool.query('SELECT status, status_event_at FROM reports WHERE id = $1', [
      report.id,
    ]);
    expect(rows[0].status).toBe('InProgress');
    expect(new Date(rows[0].status_event_at).toISOString()).toBe(newerAt.toISOString());
  });

  it('equal timestamp does not overwrite', async () => {
    const at = new Date().toISOString();
    const report = await seedReport({ status: 'Assigned', statusEventAt: new Date(at) });
    const envelope = statusChangedEnvelope(report.id, 'Resolved', at);

    const outcome = await handleReportStatusChanged({ pool, envelope });
    expect(outcome).toEqual({ result: 'processed', updated: false });

    const { rows } = await pool.query('SELECT status FROM reports WHERE id = $1', [report.id]);
    expect(rows[0].status).toBe('Assigned');
  });

  it('ignores events for unknown report ids without throwing', async () => {
    const envelope = statusChangedEnvelope(uuidv4(), 'Assigned', new Date().toISOString());
    const outcome = await handleReportStatusChanged({ pool, envelope });
    expect(outcome).toEqual({ result: 'processed', updated: false });
  });

  it('rejects schema-invalid event payloads before recording processed', async () => {
    const report = await seedReport();
    const envelope = statusChangedEnvelope(report.id, 'Assigned', new Date().toISOString(), {
      toStatus: 'NotAStatus',
    });

    await expect(handleReportStatusChanged({ pool, envelope })).rejects.toMatchObject({
      name: 'ValidationError',
    });
    const processed = await pool.query('SELECT COUNT(*)::int AS count FROM processed_events');
    expect(processed.rows[0].count).toBe(0);
  });

  it('rejects report.status_changed payloads missing citizenId before recording processed', async () => {
    const report = await seedReport();
    const envelope = statusChangedEnvelope(report.id, 'Assigned', new Date().toISOString());
    delete envelope.data.citizenId;

    await expect(handleReportStatusChanged({ pool, envelope })).rejects.toMatchObject({
      name: 'ValidationError',
    });
    const processed = await pool.query('SELECT COUNT(*)::int AS count FROM processed_events');
    expect(processed.rows[0].count).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Event handlers — report.assigned
// ---------------------------------------------------------------------------

describe('report.assigned handler', () => {
  it('updates department_id, officer_id, and assignment_event_at; syncs to API', async () => {
    const report = await seedReport();
    const departmentId = uuidv4();
    const officerId = uuidv4();
    const occurredAt = new Date().toISOString();
    const envelope = assignedEnvelope(report.id, {
      citizenId: report.citizen_id,
      departmentId,
      officerId,
      occurredAt,
    });

    const outcome = await handleReportAssigned({ pool, envelope });
    expect(outcome).toEqual({ result: 'processed', updated: true });

    const { rows } = await pool.query('SELECT * FROM reports WHERE id = $1', [report.id]);
    expect(rows[0].department_id).toBe(departmentId);
    expect(rows[0].officer_id).toBe(officerId);
    expect(new Date(rows[0].assignment_event_at).toISOString()).toBe(occurredAt);

    // Visible via API to admin and to officers of the department
    const asAdmin = await request(baseApp)
      .get(`/reports/${report.id}`)
      .set(bearer(tokenFor('admin')));
    expect(asAdmin.status).toBe(200);
    expect(asAdmin.body.department_id).toBe(departmentId);
    expect(asAdmin.body.officer_id).toBe(officerId);
    expect(asAdmin).toSatisfyApiSpec();

    const asOfficer = await request(baseApp)
      .get(`/reports/${report.id}`)
      .set(bearer(tokenFor('officer', { departmentId })));
    expect(asOfficer.status).toBe(200);
  });

  it('is idempotent when the same event is delivered twice', async () => {
    const report = await seedReport();
    const departmentId = uuidv4();
    const envelope = assignedEnvelope(report.id, {
      citizenId: report.citizen_id,
      departmentId,
      officerId: uuidv4(),
    });

    const first = await handleReportAssigned({ pool, envelope });
    const second = await handleReportAssigned({ pool, envelope });

    expect(first).toEqual({ result: 'processed', updated: true });
    expect(second).toEqual({ result: 'duplicate', updated: false });

    const processed = await pool.query('SELECT COUNT(*)::int AS count FROM processed_events');
    expect(processed.rows[0].count).toBe(1);
  });

  it('stale assignment event does not overwrite a newer assignment', async () => {
    const newerAt = new Date();
    const currentDept = uuidv4();
    const currentOfficer = uuidv4();
    const report = await seedReport({
      departmentId: currentDept,
      officerId: currentOfficer,
      assignmentEventAt: newerAt,
    });
    const envelope = assignedEnvelope(report.id, {
      citizenId: report.citizen_id,
      departmentId: uuidv4(),
      officerId: uuidv4(),
      occurredAt: new Date(newerAt.getTime() - 60000).toISOString(),
    });

    const outcome = await handleReportAssigned({ pool, envelope });
    expect(outcome).toEqual({ result: 'processed', updated: false });

    const { rows } = await pool.query('SELECT * FROM reports WHERE id = $1', [report.id]);
    expect(rows[0].department_id).toBe(currentDept);
    expect(rows[0].officer_id).toBe(currentOfficer);
    expect(new Date(rows[0].assignment_event_at).toISOString()).toBe(newerAt.toISOString());
  });

  it('accepts a null officerId', async () => {
    const report = await seedReport();
    const departmentId = uuidv4();
    const envelope = assignedEnvelope(report.id, {
      citizenId: report.citizen_id,
      departmentId,
      officerId: null,
    });

    const outcome = await handleReportAssigned({ pool, envelope });
    expect(outcome).toEqual({ result: 'processed', updated: true });

    const { rows } = await pool.query(
      'SELECT department_id, officer_id FROM reports WHERE id = $1',
      [report.id]
    );
    expect(rows[0].department_id).toBe(departmentId);
    expect(rows[0].officer_id).toBeNull();
  });

  it('rejects schema-invalid event payloads before recording processed', async () => {
    const report = await seedReport();
    const envelope = assignedEnvelope(report.id, {
      citizenId: report.citizen_id,
      departmentId: uuidv4(),
    });
    delete envelope.data.departmentName;

    await expect(handleReportAssigned({ pool, envelope })).rejects.toMatchObject({
      name: 'ValidationError',
    });
    const processed = await pool.query('SELECT COUNT(*)::int AS count FROM processed_events');
    expect(processed.rows[0].count).toBe(0);
  });

  it('Feature: civic-link, Property 12: Issue-service department sync', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.uuid(),
        fc.option(fc.uuid(), { nil: null }),
        async (departmentId, officerId) => {
          const report = await seedReport();
          const envelope = assignedEnvelope(report.id, {
            citizenId: report.citizen_id,
            departmentId,
            officerId,
          });

          const outcome = await handleReportAssigned({ pool, envelope });
          expect(outcome).toEqual({ result: 'processed', updated: true });

          const { rows } = await pool.query(
            'SELECT department_id, officer_id FROM reports WHERE id = $1',
            [report.id]
          );
          expect(rows[0].department_id).toBe(departmentId);
          expect(rows[0].officer_id).toBe(officerId);
        }
      ),
      { numRuns: 100 }
    );
  }, 180000);
});

// ---------------------------------------------------------------------------
// Property 5: valid coordinates required
// ---------------------------------------------------------------------------

/**
 * Feature: civic-link, Property 6: Role-scoped report visibility
 * Feature: civic-link, Property 12: Issue-service department sync
 * Feature: civic-link, Property 5: Report submission requires valid coordinates
 * Feature: civic-link, Property 4: Event idempotency
 */
describe('Feature: civic-link, Property 5: Report submission requires valid coordinates', () => {
  it('returns 422 iff geo returns valid:false and persists only valid reports', async () => {
    const token = tokenFor('citizen');
    let persisted = 0;

    await fc.assert(
      fc.asyncProperty(
        fc.double({ min: -200, max: 200, noNaN: true, noDefaultInfinity: true }),
        fc.double({ min: -400, max: 400, noNaN: true, noDefaultInfinity: true }),
        fc.boolean(),
        async (latitude, longitude, valid) => {
          const geoClient = {
            post: jest.fn(async () => ({
              data: valid ? { valid: true } : { valid: false, reason: 'rejected by geo' },
            })),
            get: jest.fn(async () => ({ data: 'Some address' })),
          };
          const app = buildApp(geoClient);

          const res = await multipartRequest(app, token, { latitude, longitude });

          expect(res.status).toBe(valid ? 201 : 422);
          if (!valid) {
            expect(res.body.error.code).toBe('INVALID_COORDINATES');
          } else {
            persisted += 1;
          }
          expect(geoClient.post).toHaveBeenCalledTimes(1);

          const { rows } = await pool.query('SELECT COUNT(*)::int AS count FROM reports');
          expect(rows[0].count).toBe(persisted);
        }
      ),
      { numRuns: 100 }
    );
  }, 300000);
});
