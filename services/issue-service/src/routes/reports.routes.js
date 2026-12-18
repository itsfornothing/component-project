'use strict';

const express = require('express');
const reportsController = require('../controllers/reports.controller');
const { requireMultipart } = require('../middleware/requireMultipart');
const { upload, multerErrorHandler, validatePhotoFile } = require('../services/photo.service');

/**
 * Creates the /reports router.
 * @param {Object} deps
 * @param {import('pg').Pool} deps.pool
 * @param {Object} deps.auth
 * @param {Object} deps.geoClient
 * @param {Object} deps.config
 * @returns {express.Router}
 */
function createReportsRoutes(deps) {
  const router = express.Router();

  router.use((req, _res, next) => {
    req.deps = deps;
    next();
  });

  // POST /reports — citizens only; multipart with optional photo
  router.post(
    '/',
    deps.auth.requireAuth(['citizen']),
    requireMultipart(),
    upload.single('photo'),
    multerErrorHandler,
    validatePhotoFile,
    reportsController.createReport
  );

  // GET /reports — any authenticated role, role-scoped in the service
  router.get('/', deps.auth.requireAuth(), reportsController.listReports);

  // GET /reports/:id/photo — owner, officer (department), or admin
  router.get('/:id/photo', deps.auth.requireAuth(), reportsController.getReportPhoto);

  // GET /reports/:id — owner, officer (department), or admin; 404 otherwise
  router.get('/:id', deps.auth.requireAuth(), reportsController.getReport);

  return router;
}

module.exports = { createReportsRoutes };
