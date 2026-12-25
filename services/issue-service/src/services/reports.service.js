'use strict';

const fs = require('fs/promises');
const path = require('path');
const { z } = require('zod');
const { v4: uuidv4 } = require('uuid');
const { HttpError } = require('@civic-link/service-kit');
const { enqueue } = require('@civic-link/event-contracts');
const reportRepository = require('../repositories/report.repository');
const categoryRepository = require('../repositories/category.repository');
const { processAndSavePhoto, cleanupPhotos, DEFAULT_UPLOADS_DIR } = require('./photo.service');

const STATUSES = ['Submitted', 'Assigned', 'InProgress', 'Resolved', 'Rejected'];

/**
 * Multipart fields arrive as strings. Converts a non-empty string to a number
 * (leaving empty/missing values for zod to reject as required/invalid).
 */
function coordinateField(name) {
  return z.preprocess(
    (value) => (typeof value === 'string' && value.trim() !== '' ? Number(value) : value),
    z
      .number({
        required_error: `${name} is required`,
        invalid_type_error: `${name} must be a number`,
      })
      .finite(`${name} must be a finite number`)
  );
}

const reportFieldsSchema = z.object({
  title: z
    .string({ required_error: 'title is required', invalid_type_error: 'title must be a string' })
    .trim()
    .min(1, 'title is required'),
  description: z
    .string({
      required_error: 'description is required',
      invalid_type_error: 'description must be a string',
    })
    .trim()
    .min(1, 'description is required'),
  category: z
    .string({
      required_error: 'category is required',
      invalid_type_error: 'category must be a string',
    })
    .trim()
    .min(1, 'category is required'),
  latitude: coordinateField('latitude'),
  longitude: coordinateField('longitude'),
});

const reportIdSchema = z.string().uuid();

const listQuerySchema = z.object({
  status: z.enum(STATUSES).optional(),
  category: z.string().trim().min(1).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  page: z.coerce.number().int().min(1).max(1000000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

const photoSizeQuerySchema = z.object({
  size: z.enum(['thumb']).optional(),
});

/**
 * Convert a raw reports row into the API representation.
 * NUMERIC columns come back from pg as strings, so they are coerced to numbers.
 * @param {Object} row
 * @returns {Object}
 */
function serializeReport(row) {
  return {
    id: row.id,
    citizen_id: row.citizen_id,
    title: row.title,
    description: row.description,
    category_id: row.category_id,
    category: row.category ?? null,
    latitude: row.latitude === null || row.latitude === undefined ? null : Number(row.latitude),
    longitude: row.longitude === null || row.longitude === undefined ? null : Number(row.longitude),
    address_text: row.address_text,
    status: row.status,
    department_id: row.department_id,
    officer_id: row.officer_id,
    status_event_at: row.status_event_at,
    assignment_event_at: row.assignment_event_at,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

/**
 * Whether a user may view a report.
 *  - admin: any report
 *  - citizen: only own reports
 *  - officer: only reports assigned to the officer's department
 * @param {{ sub: string, role: string, departmentId?: string|null }} user
 * @param {Object} report
 * @returns {boolean}
 */
function canViewReport(user, report) {
  if (!user || !report) return false;
  if (user.role === 'admin') return true;
  if (user.role === 'citizen') return report.citizen_id === user.sub;
  if (user.role === 'officer') {
    return Boolean(user.departmentId) && report.department_id === user.departmentId;
  }
  return false;
}

async function loadVisibleReport(pool, user, reportId) {
  if (!reportIdSchema.safeParse(reportId).success) {
    throw new HttpError(404, 'NOT_FOUND', 'Report not found');
  }
  const report = await reportRepository.findById(pool, reportId);
  if (!report || !canViewReport(user, report)) {
    throw new HttpError(404, 'NOT_FOUND', 'Report not found');
  }
  return report;
}

async function fetchAddressText(geoClient, latitude, longitude) {
  try {
    const response = await geoClient.get('/geo/reverse', {
      params: { lat: latitude, lng: longitude },
    });
    const data = response && response.data;
    if (typeof data === 'string' && data.trim() !== '') {
      return data;
    }
    if (data && typeof data.address === 'string' && data.address.trim() !== '') {
      return data.address;
    }
    if (data && typeof data.addressText === 'string' && data.addressText.trim() !== '') {
      return data.addressText;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Create a report: validate, verify coordinates with geo-service, reverse
 * geocode (best effort), store the optional photo, then insert the report and
 * enqueue `report.submitted` in one transaction.
 *
 * @param {Object} params
 * @param {import('pg').Pool} params.pool
 * @param {Object} params.geoClient
 * @param {string} [params.uploadsDir]
 * @param {{ sub: string, role: string }} params.user
 * @param {Object} params.body
 * @param {{ buffer: Buffer } | undefined} params.file
 * @returns {Promise<Object>} Serialized report
 */
async function createReport({ pool, geoClient, uploadsDir, user, body, file }) {
  const fields = reportFieldsSchema.parse(body || {});

  const category = await categoryRepository.findByName(pool, fields.category);
  if (!category) {
    throw new HttpError(422, 'INVALID_CATEGORY', 'Unknown category');
  }

  // Coordinate validation is owned by geo-service (Req 5.4–5.6)
  let validation;
  try {
    const response = await geoClient.post('/geo/validate', {
      latitude: fields.latitude,
      longitude: fields.longitude,
    });
    validation = response && response.data;
  } catch {
    throw new HttpError(503, 'GEO_UNAVAILABLE', 'Geo service is unavailable');
  }

  if (!validation || validation.valid !== true) {
    throw new HttpError(
      422,
      'INVALID_COORDINATES',
      (validation && validation.reason) || 'Invalid coordinates'
    );
  }

  const addressText = await fetchAddressText(geoClient, fields.latitude, fields.longitude);

  const reportId = uuidv4();
  const storageDir = path.resolve(uploadsDir || DEFAULT_UPLOADS_DIR);
  let photoPath = null;

  if (file) {
    photoPath = await processAndSavePhoto(file.buffer, reportId, storageDir);
  }

  let client;
  try {
    client = await pool.connect();
    await client.query('BEGIN');

    const row = await reportRepository.create(client, {
      reportId,
      citizenId: user.sub,
      title: fields.title,
      description: fields.description,
      categoryId: category.id,
      latitude: fields.latitude,
      longitude: fields.longitude,
      addressText,
      photoPath,
    });

    await enqueue(client, 'report.submitted', {
      reportId,
      citizenId: user.sub,
      category: category.name,
      title: fields.title,
      latitude: fields.latitude,
      longitude: fields.longitude,
      addressText,
      createdAt: new Date(row.created_at).toISOString(),
    });

    await client.query('COMMIT');

    return serializeReport({ ...row, category: category.name });
  } catch (err) {
    if (client) {
      await client.query('ROLLBACK').catch(() => {});
    }
    if (photoPath) {
      await cleanupPhotos(reportId, storageDir);
    }
    throw err;
  } finally {
    if (client) {
      client.release();
    }
  }
}

/**
 * List reports visible to the caller with filters and pagination.
 * @param {import('pg').Pool} pool
 * @param {{ sub: string, role: string, departmentId?: string|null }} user
 * @param {Object} query
 * @returns {Promise<{ data: Object[], total: number, page: number, limit: number }>}
 */
async function listReports(pool, user, query) {
  const filters = listQuerySchema.parse(query || {});
  const { rows, total } = await reportRepository.list(pool, { user, ...filters });

  return {
    data: rows.map(serializeReport),
    total,
    page: filters.page,
    limit: filters.limit,
  };
}

/**
 * Fetch a single report visible to the caller.
 * @param {import('pg').Pool} pool
 * @param {Object} user
 * @param {string} reportId
 * @returns {Promise<Object>} Serialized report
 */
async function getReport(pool, user, reportId) {
  const report = await loadVisibleReport(pool, user, reportId);
  return serializeReport(report);
}

/**
 * Resolve the file path for a report's original or thumbnail photo.
 * @param {import('pg').Pool} pool
 * @param {Object} user
 * @param {string} reportId
 * @param {'thumb'|undefined} [size]
 * @returns {Promise<string>} Absolute file path
 */
async function getReportPhotoPath(pool, user, reportId, size) {
  const { size: normalizedSize } = photoSizeQuerySchema.parse(size === undefined ? {} : { size });
  const report = await loadVisibleReport(pool, user, reportId);

  if (!report.photo_path) {
    throw new HttpError(404, 'NO_PHOTO', 'This report has no photo');
  }

  const filename = normalizedSize === 'thumb' ? 'thumb.jpg' : 'original.jpg';
  const filePath = path.resolve(report.photo_path, filename);

  try {
    await fs.access(filePath);
  } catch {
    throw new HttpError(404, 'PHOTO_NOT_FOUND', 'Photo file not found');
  }

  return filePath;
}

module.exports = {
  createReport,
  listReports,
  getReport,
  getReportPhotoPath,
  serializeReport,
  canViewReport,
  reportFieldsSchema,
  listQuerySchema,
};
