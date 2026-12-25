'use strict';

const { z } = require('zod');
const PDFDocument = require('pdfkit');
const ExcelJS = require('exceljs');
const { HttpError } = require('@civic-link/service-kit');
const {
  getSummary,
  listReports,
  listReportsForExport,
} = require('../repositories/reportFacts.repository');

const EXPORT_CAP = 10000;

const STATUS_VALUES = ['Submitted', 'Assigned', 'InProgress', 'Resolved', 'Rejected'];

const filterQuerySchema = z.object({
  from: z
    .string()
    .datetime({ offset: true, message: 'from must be an ISO 8601 date-time' })
    .optional(),
  to: z.string().datetime({ offset: true, message: 'to must be an ISO 8601 date-time' }).optional(),
  category: z.string().optional(),
  departmentId: z.string().uuid('departmentId must be a UUID').optional(),
  status: z.enum(STATUS_VALUES, { message: 'status is invalid' }).optional(),
});

const paginationSchema = z.object({
  page: z.coerce.number().int().min(1, 'page must be >= 1').default(1),
  limit: z.coerce
    .number()
    .int()
    .min(1, 'limit must be >= 1')
    .max(100, 'limit must be <= 100')
    .default(20),
});

/**
 * Validate query parameters against a Zod schema, throwing a 422 on failure.
 * @param {import('zod').ZodTypeAny} schema
 * @param {Object} query
 */
function parseQuery(schema, query) {
  const parsed = schema.safeParse(query);
  if (!parsed.success) {
    throw new HttpError(422, 'VALIDATION_ERROR', parsed.error.errors[0].message);
  }
  return parsed.data;
}

/**
 * Parse and validate pagination params.
 * @param {Object} query
 */
function parsePagination(query) {
  return parseQuery(paginationSchema, query);
}

/**
 * Build filter object from query params and user role.
 * Officers are restricted to their own department.
 * @param {Object} query
 * @param {Object} user - req.user { sub, role, departmentId }
 */
function buildFilters(query, user) {
  const isOfficer = user.role === 'officer';
  const officerDepartmentId = user.departmentId || null;
  return {
    from: query.from || undefined,
    to: query.to || undefined,
    category: query.category || undefined,
    departmentId: query.departmentId || undefined,
    status: query.status || undefined,
    // Officer role scope: force department restriction. An officer without a
    // department claim in the JWT must match no rows rather than all rows.
    forceDepartmentId: isOfficer ? officerDepartmentId || undefined : undefined,
    denyAll: isOfficer && !officerDepartmentId,
  };
}

/**
 * GET /analytics/summary
 */
async function querySummary(pool, query, user) {
  const parsed = parseQuery(filterQuerySchema, query);
  const filters = buildFilters(parsed, user);
  return getSummary(pool, filters);
}

/**
 * GET /analytics/reports
 */
async function queryReports(pool, query, user) {
  const parsedFilters = parseQuery(filterQuerySchema, query);
  const filters = buildFilters(parsedFilters, user);
  const { page, limit } = parsePagination(query);
  return listReports(pool, filters, page, limit);
}

/**
 * Build a human-readable filter description for export header.
 */
function formatFilters(query) {
  const parts = [];
  if (query.from) parts.push(`From: ${query.from}`);
  if (query.to) parts.push(`To: ${query.to}`);
  if (query.category) parts.push(`Category: ${query.category}`);
  if (query.departmentId) parts.push(`Department: ${query.departmentId}`);
  if (query.status) parts.push(`Status: ${query.status}`);
  return parts.length > 0 ? parts.join(' | ') : 'All reports';
}

/**
 * Generate a PDF export and pipe it into res.
 * @param {Object[]} rows
 * @param {Object} query - original query params for filter label
 * @param {import('http').ServerResponse} res
 */
function generatePdf(rows, query, res) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 40, size: 'A4', layout: 'landscape' });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename=export.pdf');

    // Register listeners before piping/ending so the promise cannot miss events.
    res.once('finish', resolve);
    res.once('error', reject);
    doc.on('error', reject);
    doc.pipe(res);

    // Title
    doc
      .fontSize(16)
      .font('Helvetica-Bold')
      .text('CivicLink — Analytics Export', { align: 'center' });
    doc.moveDown(0.5);

    // Filters
    doc
      .fontSize(10)
      .font('Helvetica')
      .text(`Filters: ${formatFilters(query)}`, { align: 'center' });
    doc.moveDown(1);

    // Table header
    const colWidths = [80, 100, 80, 80, 90, 120, 90, 90];
    const headers = [
      'Report ID',
      'Category',
      'Status',
      'Dept',
      'Created',
      'Dept Name',
      'Assigned',
      'Resolved',
    ];
    const tableX = doc.page.margins.left;
    let tableY = doc.y;

    doc.fontSize(9).font('Helvetica-Bold');
    let xPos = tableX;
    headers.forEach((h, i) => {
      doc.text(h, xPos, tableY, { width: colWidths[i], ellipsis: true });
      xPos += colWidths[i];
    });
    tableY += 15;

    // Divider
    doc
      .moveTo(tableX, tableY)
      .lineTo(tableX + colWidths.reduce((a, b) => a + b, 0), tableY)
      .stroke();
    tableY += 4;

    // Rows
    doc.fontSize(8).font('Helvetica');
    for (const row of rows) {
      if (tableY > doc.page.height - doc.page.margins.bottom - 20) {
        doc.addPage();
        tableY = doc.page.margins.top;
      }
      const cells = [
        (row.reportId || '').slice(0, 8) + '…',
        row.category || '-',
        row.status || '-',
        (row.departmentId || '-').slice(0, 8),
        row.createdAt ? new Date(row.createdAt).toISOString().slice(0, 10) : '-',
        row.departmentName || '-',
        row.assignedAt ? new Date(row.assignedAt).toISOString().slice(0, 10) : '-',
        row.resolvedAt ? new Date(row.resolvedAt).toISOString().slice(0, 10) : '-',
      ];
      xPos = tableX;
      cells.forEach((cell, i) => {
        doc.text(cell, xPos, tableY, { width: colWidths[i], ellipsis: true });
        xPos += colWidths[i];
      });
      tableY += 14;
    }

    doc.end();
  });
}

/**
 * Generate an XLSX export and pipe it into res.
 * @param {Object[]} rows
 * @param {import('http').ServerResponse} res
 */
async function generateXlsx(rows, res) {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Report Facts');

  sheet.columns = [
    { header: 'Report ID', key: 'reportId', width: 36 },
    { header: 'Category', key: 'category', width: 20 },
    { header: 'Title', key: 'title', width: 30 },
    { header: 'Status', key: 'status', width: 15 },
    { header: 'Department ID', key: 'departmentId', width: 36 },
    { header: 'Department Name', key: 'departmentName', width: 24 },
    { header: 'Created At', key: 'createdAt', width: 22 },
    { header: 'Assigned At', key: 'assignedAt', width: 22 },
    { header: 'Resolved At', key: 'resolvedAt', width: 22 },
    { header: 'Latitude', key: 'latitude', width: 12 },
    { header: 'Longitude', key: 'longitude', width: 12 },
  ];

  for (const row of rows) {
    sheet.addRow({
      reportId: row.reportId,
      category: row.category,
      title: row.title,
      status: row.status,
      departmentId: row.departmentId,
      departmentName: row.departmentName,
      createdAt: row.createdAt || null,
      assignedAt: row.assignedAt || null,
      resolvedAt: row.resolvedAt || null,
      latitude: row.latitude,
      longitude: row.longitude,
    });
  }

  res.setHeader(
    'Content-Type',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  );
  res.setHeader('Content-Disposition', 'attachment; filename=export.xlsx');

  await workbook.xlsx.write(res);
}

/**
 * GET /analytics/export
 */
async function exportReports(pool, query, user, res) {
  const format = query.format;
  if (!format || !['pdf', 'xlsx'].includes(format)) {
    return {
      error: { status: 400, code: 'INVALID_FORMAT', message: 'format must be pdf or xlsx' },
    };
  }

  const parsedFilters = parseQuery(filterQuerySchema, query);
  const filters = buildFilters(parsedFilters, user);
  const rows = await listReportsForExport(pool, filters, EXPORT_CAP);

  if (format === 'pdf') {
    await generatePdf(rows, query, res);
  } else {
    await generateXlsx(rows, res);
  }

  return null; // response already written
}

module.exports = {
  querySummary,
  queryReports,
  exportReports,
  buildFilters,
  parsePagination,
};
