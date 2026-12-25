'use strict';

const reportsService = require('../services/reports.service');

/**
 * POST /reports
 */
async function createReport(req, res, next) {
  try {
    const report = await reportsService.createReport({
      pool: req.deps.pool,
      geoClient: req.deps.geoClient,
      user: req.user,
      body: req.body,
      file: req.file,
    });
    res.status(201).json(report);
  } catch (error) {
    next(error);
  }
}

/**
 * GET /reports
 */
async function listReports(req, res, next) {
  try {
    const result = await reportsService.listReports(req.deps.pool, req.user, req.query);
    res.json(result);
  } catch (error) {
    next(error);
  }
}

/**
 * GET /reports/:id
 */
async function getReport(req, res, next) {
  try {
    const report = await reportsService.getReport(req.deps.pool, req.user, req.params.id);
    res.json(report);
  } catch (error) {
    next(error);
  }
}

/**
 * GET /reports/:id/photo
 */
async function getReportPhoto(req, res, next) {
  try {
    const url = await reportsService.getReportPhotoUrl(
      req.deps.pool,
      req.user,
      req.params.id,
      req.query.size
    );
    // Redirect browser/client directly to the Cloudinary CDN URL
    res.redirect(302, url);
  } catch (error) {
    next(error);
  }
}

module.exports = { createReport, listReports, getReport, getReportPhoto };
