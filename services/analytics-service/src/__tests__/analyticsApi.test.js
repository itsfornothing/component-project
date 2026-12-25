'use strict';

/**
 * API and contract tests for analytics-service — task 17.
 *
 * Covers:
 *  - GET /analytics/summary  (200, officer scoping, 401, 403)
 *  - GET /analytics/reports  (200, pagination, officer scoping, 401, 403)
 *  - GET /analytics/export   (pdf 200, xlsx 200, 400 bad format, 401, 403)
 *  - jest-openapi contract validation for every success response
 */

const path = require('path');
const { randomUUID: uuidv4 } = require('crypto');
const supertest = require('supertest');
const ExcelJS = require('exceljs');

const { startPostgres } = require('@civic-link/service-kit/test-utils');
const { runMigrations } = require('@civic-link/service-kit');
const { makeTestKeys } = require('@civic-link/auth-middleware/test-utils');
const { createAuth } = require('@civic-link/auth-middleware');
const { createApp } = require('../app');

// Setup jest-openapi
const jestOpenAPI = require('jest-openapi').default;
jestOpenAPI(path.join(__dirname, '../../openapi.yaml'));

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

let pg;
let app;
let request;
let keys;
let adminToken;
let officerToken;
let citizenToken;

const deptId = uuidv4();
const otherDeptId = uuidv4();

async function seedFact(pool, overrides = {}) {
  const reportId = uuidv4();
  const defaults = {
    report_id: reportId,
    citizen_id: uuidv4(),
    category: 'Roads',
    title: 'Test report',
    status: 'Submitted',
    department_id: deptId,
    department_name: 'Roads Dept',
    created_at: new Date().toISOString(),
    assigned_at: null,
    resolved_at: null,
    latitude: 51.5,
    longitude: -0.1,
    submitted_event_at: new Date().toISOString(),
    status_event_at: null,
    assignment_event_at: null,
  };
  const f = { ...defaults, ...overrides };

  await pool.query(
    `INSERT INTO report_facts
       (report_id, citizen_id, category, title, status,
        department_id, department_name,
        created_at, assigned_at, resolved_at,
        latitude, longitude,
        submitted_event_at, status_event_at, assignment_event_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
     ON CONFLICT (report_id) DO NOTHING`,
    [
      f.report_id,
      f.citizen_id,
      f.category,
      f.title,
      f.status,
      f.department_id,
      f.department_name,
      f.created_at,
      f.assigned_at,
      f.resolved_at,
      f.latitude,
      f.longitude,
      f.submitted_event_at,
      f.status_event_at,
      f.assignment_event_at,
    ]
  );
  return f;
}

// ---------------------------------------------------------------------------
// Setup / teardown
// ---------------------------------------------------------------------------

beforeAll(async () => {
  pg = await startPostgres({ postgis: false });
  await runMigrations(pg.pool, path.join(__dirname, '../migrations'));

  keys = makeTestKeys();
  const auth = createAuth({ getKey: keys.getKey });

  app = createApp({ pool: pg.pool, auth });
  request = supertest(app);

  const officerId = uuidv4();
  adminToken = keys.signToken({ sub: uuidv4(), role: 'admin', departmentId: null });
  officerToken = keys.signToken({ sub: officerId, role: 'officer', departmentId: deptId });
  citizenToken = keys.signToken({ sub: uuidv4(), role: 'citizen', departmentId: null });

  // Seed a known dataset:
  //   3 reports in deptId (Roads), 2 Submitted 1 Resolved
  //   1 report in otherDeptId
  await seedFact(pg.pool, {
    status: 'Submitted',
    department_id: deptId,
    department_name: 'Roads Dept',
    category: 'Roads',
  });
  await seedFact(pg.pool, {
    status: 'Submitted',
    department_id: deptId,
    department_name: 'Roads Dept',
    category: 'Water',
  });
  await seedFact(pg.pool, {
    status: 'Resolved',
    department_id: deptId,
    department_name: 'Roads Dept',
    category: 'Roads',
    created_at: new Date(Date.now() - 3600 * 1000).toISOString(),
    resolved_at: new Date().toISOString(),
    status_event_at: new Date().toISOString(),
  });
  await seedFact(pg.pool, {
    status: 'Submitted',
    department_id: otherDeptId,
    department_name: 'Water Dept',
    category: 'Water',
  });
}, 120000);

afterAll(async () => {
  if (pg) await pg.stop();
});

// ---------------------------------------------------------------------------
// GET /analytics/summary
// ---------------------------------------------------------------------------

describe('GET /analytics/summary', () => {
  it('401 when unauthenticated', async () => {
    const res = await request.get('/analytics/summary');
    expect(res.status).toBe(401);
  });

  it('403 when citizen', async () => {
    const res = await request
      .get('/analytics/summary')
      .set('Authorization', `Bearer ${citizenToken}`);
    expect(res.status).toBe(403);
  });

  it('200 admin sees all departments', async () => {
    const res = await request
      .get('/analytics/summary')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res).toSatisfyApiSpec();

    const { byStatus, byCategory, byDepartment, avgResolutionHours } = res.body;

    // We seeded 4 total facts; admin sees all
    const totalCount = byStatus.reduce((sum, s) => sum + s.count, 0);
    expect(totalCount).toBeGreaterThanOrEqual(4);

    // At least two departments represented
    expect(byDepartment.length).toBeGreaterThanOrEqual(2);

    // avgResolutionHours is a number or null
    expect(avgResolutionHours === null || typeof avgResolutionHours === 'number').toBe(true);
    expect(byCategory).toBeInstanceOf(Array);
    expect(byStatus).toBeInstanceOf(Array);
  });

  it('200 officer sees only own department', async () => {
    const res = await request
      .get('/analytics/summary')
      .set('Authorization', `Bearer ${officerToken}`);

    expect(res.status).toBe(200);
    expect(res).toSatisfyApiSpec();

    const { byDepartment } = res.body;

    // All returned departments must be the officer's department
    byDepartment.forEach((d) => {
      expect(d.departmentId).toBe(deptId);
    });

    // Officer sees 3 reports in their dept
    const totalCount = res.body.byStatus.reduce((sum, s) => sum + s.count, 0);
    expect(totalCount).toBe(3);
  });

  it('200 officer with no departmentId claim sees zero rows', async () => {
    const noDeptToken = keys.signToken({
      sub: uuidv4(),
      role: 'officer',
      departmentId: null,
    });

    const res = await request
      .get('/analytics/summary')
      .set('Authorization', `Bearer ${noDeptToken}`);

    expect(res.status).toBe(200);
    expect(res).toSatisfyApiSpec();
    expect(res.body.byStatus).toEqual([]);
    expect(res.body.byCategory).toEqual([]);
    expect(res.body.byDepartment).toEqual([]);
    expect(res.body.avgResolutionHours).toBeNull();
  });

  it('200 admin filtered by departmentId', async () => {
    const res = await request
      .get(`/analytics/summary?departmentId=${deptId}`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    const total = res.body.byStatus.reduce((sum, s) => sum + s.count, 0);
    expect(total).toBe(3);
  });

  it('200 filter by status=Resolved gives correct count', async () => {
    const res = await request
      .get('/analytics/summary?status=Resolved')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    const resolvedEntry = res.body.byStatus.find((s) => s.status === 'Resolved');
    expect(resolvedEntry).toBeDefined();
    expect(resolvedEntry.count).toBeGreaterThanOrEqual(1);
  });

  it('200 avgResolutionHours is a positive number when resolved reports exist', async () => {
    const res = await request
      .get('/analytics/summary')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    expect(typeof res.body.avgResolutionHours === 'number').toBe(true);
    expect(res.body.avgResolutionHours).toBeGreaterThan(0);
  });

  it('200 officer cannot override department scope with departmentId query', async () => {
    const res = await request
      .get(`/analytics/summary?departmentId=${otherDeptId}`)
      .set('Authorization', `Bearer ${officerToken}`);

    expect(res.status).toBe(200);
    expect(res).toSatisfyApiSpec();
    const total = res.body.byStatus.reduce((sum, s) => sum + s.count, 0);
    expect(total).toBe(3);
    res.body.byDepartment.forEach((d) => expect(d.departmentId).toBe(deptId));
  });

  it('422 when status is not a valid enum value', async () => {
    const res = await request
      .get('/analytics/summary?status=Unknown')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res).toSatisfyApiSpec();
  });

  it('422 when departmentId is not a UUID', async () => {
    const res = await request
      .get('/analytics/summary?departmentId=not-a-uuid')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res).toSatisfyApiSpec();
  });

  it('422 when a date filter is not an ISO date-time', async () => {
    const res = await request
      .get('/analytics/summary?from=not-a-date')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res).toSatisfyApiSpec();
  });

  it('200 applies from/to filters to created_at', async () => {
    const future = new Date(Date.now() + 86400 * 1000).toISOString();
    const past = new Date(0).toISOString();

    const futureRes = await request
      .get(`/analytics/summary?from=${encodeURIComponent(future)}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(futureRes.status).toBe(200);
    expect(futureRes.body.byStatus).toEqual([]);

    const pastRes = await request
      .get(`/analytics/summary?to=${encodeURIComponent(past)}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(pastRes.status).toBe(200);
    expect(pastRes.body.byStatus).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// GET /analytics/reports
// ---------------------------------------------------------------------------

describe('GET /analytics/reports', () => {
  it('401 when unauthenticated', async () => {
    const res = await request.get('/analytics/reports');
    expect(res.status).toBe(401);
  });

  it('403 when citizen', async () => {
    const res = await request
      .get('/analytics/reports')
      .set('Authorization', `Bearer ${citizenToken}`);
    expect(res.status).toBe(403);
  });

  it('200 admin gets all reports with pagination metadata', async () => {
    const res = await request
      .get('/analytics/reports?page=1&limit=10')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res).toSatisfyApiSpec();

    const { rows, total, page, limit } = res.body;
    expect(Array.isArray(rows)).toBe(true);
    expect(total).toBeGreaterThanOrEqual(4);
    expect(page).toBe(1);
    expect(limit).toBe(10);
  });

  it('200 officer sees only own department', async () => {
    const res = await request
      .get('/analytics/reports')
      .set('Authorization', `Bearer ${officerToken}`);

    expect(res.status).toBe(200);
    expect(res).toSatisfyApiSpec();

    const { rows, total } = res.body;
    expect(total).toBe(3);
    rows.forEach((r) => {
      expect(r.departmentId).toBe(deptId);
    });
  });

  it('200 officer with no departmentId claim sees zero reports', async () => {
    const noDeptToken = keys.signToken({
      sub: uuidv4(),
      role: 'officer',
      departmentId: null,
    });

    const res = await request
      .get('/analytics/reports')
      .set('Authorization', `Bearer ${noDeptToken}`);

    expect(res.status).toBe(200);
    expect(res).toSatisfyApiSpec();
    expect(res.body.rows).toEqual([]);
    expect(res.body.total).toBe(0);
  });

  it('200 filter by category=Roads', async () => {
    const res = await request
      .get('/analytics/reports?category=Roads')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    res.body.rows.forEach((r) => expect(r.category).toBe('Roads'));
  });

  it('200 pagination: limit=1 returns 1 row', async () => {
    const res = await request
      .get('/analytics/reports?limit=1&page=1')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.rows.length).toBe(1);
    expect(res.body.limit).toBe(1);
  });

  it('200 second page when limit=1', async () => {
    const page1 = await request
      .get('/analytics/reports?limit=1&page=1')
      .set('Authorization', `Bearer ${adminToken}`);
    const page2 = await request
      .get('/analytics/reports?limit=1&page=2')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(page1.status).toBe(200);
    expect(page2.status).toBe(200);
    // Different rows
    if (page1.body.rows[0] && page2.body.rows[0]) {
      expect(page1.body.rows[0].reportId).not.toBe(page2.body.rows[0].reportId);
    }
  });

  it('200 defaults page=1 limit=20 when pagination omitted', async () => {
    const res = await request
      .get('/analytics/reports')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.page).toBe(1);
    expect(res.body.limit).toBe(20);
    expect(res).toSatisfyApiSpec();
  });

  it('422 for invalid pagination values', async () => {
    const cases = ['page=0', 'page=abc', 'page=1.5', 'limit=0', 'limit=101', 'limit=abc'];
    for (const query of cases) {
      const res = await request
        .get(`/analytics/reports?${query}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(422);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
      expect(res).toSatisfyApiSpec();
    }
  });

  it('422 for invalid filters on reports list', async () => {
    const invalidQueries = ['status=Nope', 'departmentId=bad', 'from=not-a-date', 'to=not-a-date'];
    for (const query of invalidQueries) {
      const res = await request
        .get(`/analytics/reports?${query}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(422);
      expect(res).toSatisfyApiSpec();
    }
  });
});

// ---------------------------------------------------------------------------
// GET /analytics/export
// ---------------------------------------------------------------------------

describe('GET /analytics/export', () => {
  it('401 when unauthenticated', async () => {
    const res = await request.get('/analytics/export?format=pdf');
    expect(res.status).toBe(401);
  });

  it('403 when citizen', async () => {
    const res = await request
      .get('/analytics/export?format=pdf')
      .set('Authorization', `Bearer ${citizenToken}`);
    expect(res.status).toBe(403);
  });

  it('400 when format is missing', async () => {
    const res = await request.get('/analytics/export').set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_FORMAT');
  });

  it('400 when format is unknown', async () => {
    const res = await request
      .get('/analytics/export?format=csv')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_FORMAT');
  });

  it('422 for invalid filters on export', async () => {
    const res = await request
      .get('/analytics/export?format=xlsx&departmentId=not-a-uuid')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res).toSatisfyApiSpec();
  });

  it('200 PDF — response starts with %PDF and has correct Content-Disposition', async () => {
    const res = await request
      .get('/analytics/export?format=pdf')
      .set('Authorization', `Bearer ${adminToken}`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/application\/pdf/);
    expect(res.headers['content-disposition']).toMatch(/attachment.*export\.pdf/);

    const body = res.body;
    const pdfHeader = body.slice(0, 4).toString('ascii');
    expect(pdfHeader).toBe('%PDF');
    expect(body.length).toBeGreaterThan(0);
  });

  it('200 XLSX — reopens with exceljs and contains expected rows', async () => {
    // Seed a specific row so we can assert it appears in the export
    const specificReportId = uuidv4();
    await seedFact(pg.pool, {
      report_id: specificReportId,
      status: 'Submitted',
      department_id: deptId,
      department_name: 'Roads Dept',
      category: 'Drainage',
      title: 'Export test report',
    });

    const res = await request
      .get('/analytics/export?format=xlsx')
      .set('Authorization', `Bearer ${adminToken}`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(
      /application\/vnd\.openxmlformats-officedocument\.spreadsheetml\.sheet/
    );
    expect(res.headers['content-disposition']).toMatch(/attachment.*export\.xlsx/);

    // Verify the buffer starts with PK (zip magic bytes for xlsx)
    const body = res.body;
    expect(body.slice(0, 2).toString('ascii')).toBe('PK');

    // Parse with exceljs and verify our seeded row is present
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(body);

    const sheet = workbook.getWorksheet('Report Facts');
    expect(sheet).toBeDefined();

    const dataRows = [];
    sheet.eachRow((row, rowNumber) => {
      if (rowNumber > 1) {
        // skip header; row.values is 1-indexed with undefined at [0]
        dataRows.push(row.values);
      }
    });

    // Find our specific report by ID (cells are values, not keyed)
    // Column 1 is Report ID (reportId)
    const found = dataRows.some((row) => row.some((cell) => cell === specificReportId));
    expect(found).toBe(true);
  }, 30000);

  it('200 XLSX officer export is scoped to own department', async () => {
    const res = await request
      .get('/analytics/export?format=xlsx')
      .set('Authorization', `Bearer ${officerToken}`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });

    expect(res.status).toBe(200);

    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(res.body);
    const sheet = workbook.getWorksheet('Report Facts');

    const headers = sheet.getRow(1).values; // [undefined, 'Report ID', 'Category', ...]
    const deptIdColIndex = headers.findIndex((h) => h === 'Department ID');

    const dataRows = [];
    sheet.eachRow((row, rowNumber) => {
      if (rowNumber > 1) dataRows.push(row.values);
    });

    // All rows should belong to the officer's department
    for (const row of dataRows) {
      const rowDeptId = row[deptIdColIndex];
      expect(rowDeptId).toBe(deptId);
    }
  }, 30000);
});

// ---------------------------------------------------------------------------
// GET /health  (sanity check)
// ---------------------------------------------------------------------------

describe('GET /health', () => {
  it('200 no auth required', async () => {
    const res = await request.get('/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
  });
});

describe('OpenAPI docs', () => {
  it('serves Swagger UI at /docs/', async () => {
    const res = await request.get('/docs/');
    expect(res.status).toBe(200);
    expect(res.text).toMatch(/swagger-ui/i);
  });
});
