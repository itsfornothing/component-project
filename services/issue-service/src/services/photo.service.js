'use strict';

const multer = require('multer');
const sharp = require('sharp');
const { HttpError } = require('@civic-link/service-kit');
const { uploadImage, deleteImages } = require('./cloudinary.service');

// Magic bytes for allowed image types
const MAGIC_BYTES = {
  JPEG: Buffer.from([0xff, 0xd8, 0xff]),
  PNG: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
};

const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5 MB
const THUMB_SIZE = 200;
const SAFE_REPORT_ID = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

/**
 * Checks whether a buffer starts with JPEG or PNG magic bytes.
 * @param {Buffer} buf
 * @returns {'jpeg'|'png'|null}
 */
function detectImageType(buf) {
  if (!Buffer.isBuffer(buf)) {
    return null;
  }
  if (
    buf.length >= MAGIC_BYTES.JPEG.length &&
    buf.subarray(0, MAGIC_BYTES.JPEG.length).equals(MAGIC_BYTES.JPEG)
  ) {
    return 'jpeg';
  }
  if (
    buf.length >= MAGIC_BYTES.PNG.length &&
    buf.subarray(0, MAGIC_BYTES.PNG.length).equals(MAGIC_BYTES.PNG)
  ) {
    return 'png';
  }
  return null;
}

/**
 * Multer instance using memory storage with a 5 MB file-size limit.
 * Busboy emits LIMIT_FILE_SIZE as soon as the received byte count reaches the
 * configured limit, so the limit is set to MAX_FILE_SIZE + 1: files of exactly
 * 5 MB are accepted, while anything larger triggers LIMIT_FILE_SIZE (mapped
 * to 422 by multerErrorHandler).
 */
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE + 1, files: 1 },
});

/**
 * Express error-handling middleware that maps multer errors to HTTP errors
 * before they reach the controller.
 *  - LIMIT_FILE_SIZE (file over 5 MB)      → 422 FILE_TOO_LARGE
 *  - Any other MulterError (bad field etc.) → 400 MALFORMED_REQUEST
 */
// eslint-disable-next-line no-unused-vars
function multerErrorHandler(err, _req, _res, next) {
  if (err && err.code === 'LIMIT_FILE_SIZE') {
    return next(new HttpError(422, 'FILE_TOO_LARGE', 'Photo must not exceed 5 MB'));
  }
  if (err instanceof HttpError) {
    return next(err);
  }
  if (err && err.name === 'MulterError') {
    return next(new HttpError(400, 'MALFORMED_REQUEST', err.message));
  }
  // Busboy reports malformed multipart bodies (missing boundary, truncated
  // form) as plain Errors rather than MulterErrors.
  if (
    err &&
    typeof err.message === 'string' &&
    /^(Multipart:|Unexpected end of form|Malformed part header)/.test(err.message)
  ) {
    return next(new HttpError(400, 'MALFORMED_REQUEST', err.message));
  }
  return next(err);
}

/**
 * Validates the uploaded file buffer against allowed magic bytes.
 * Throws HttpError 422 for unsupported types.
 * @param {Buffer} buf
 * @returns {'jpeg'|'png'}
 */
function validateImageBuffer(buf) {
  const type = detectImageType(buf);
  if (!type) {
    throw new HttpError(422, 'INVALID_FILE_TYPE', 'Only JPEG and PNG images are accepted');
  }
  return type;
}

/**
 * Express middleware that validates the magic bytes of `req.file` (if present)
 * so unsupported file types are rejected before controller logic runs.
 */
function validatePhotoFile(req, _res, next) {
  if (!req.file) {
    return next();
  }
  try {
    validateImageBuffer(req.file.buffer);
    return next();
  } catch (err) {
    return next(err);
  }
}

function assertSafeReportId(reportId) {
  if (typeof reportId !== 'string' || !SAFE_REPORT_ID.test(reportId)) {
    throw new Error('Invalid reportId for photo storage');
  }
}

/**
 * Processes the uploaded image with sharp (strips EXIF) then uploads both
 * the original and a 200×200 thumbnail to Cloudinary.
 *
 * @param {Buffer} buf - Raw upload buffer
 * @param {string} reportId - UUID for the report
 * @returns {Promise<{ originalUrl: string, thumbUrl: string }>} Cloudinary URLs
 */
async function processAndSavePhoto(buf, reportId) {
  assertSafeReportId(reportId);
  validateImageBuffer(buf);

  let originalBuf;
  let thumbBuf;
  try {
    [originalBuf, thumbBuf] = await Promise.all([
      sharp(buf).rotate().jpeg().toBuffer(),
      sharp(buf).rotate().resize(THUMB_SIZE, THUMB_SIZE, { fit: 'cover' }).jpeg().toBuffer(),
    ]);
  } catch {
    throw new HttpError(422, 'INVALID_IMAGE', 'Photo could not be processed as a valid image');
  }

  const results = await Promise.allSettled([
    uploadImage(originalBuf, reportId, 'original'),
    uploadImage(thumbBuf, reportId, 'thumb'),
  ]);

  const urlsValid = results.every(
    (result) => result.status === 'fulfilled' && typeof result.value === 'string' && result.value
  );
  if (!urlsValid) {
    try {
      await deleteImages(reportId);
    } catch {
      // Best-effort cleanup of any partially uploaded assets
    }
    throw new HttpError(502, 'PHOTO_STORAGE_ERROR', 'Photo storage is unavailable');
  }

  return {
    originalUrl: results[0].value,
    thumbUrl: results[1].value,
  };
}

/**
 * Deletes Cloudinary assets for a report (called on transaction rollback).
 * Best-effort: never throws.
 * @param {string} reportId
 */
async function cleanupPhotos(reportId) {
  if (typeof reportId !== 'string' || !SAFE_REPORT_ID.test(reportId)) {
    return;
  }
  try {
    await deleteImages(reportId);
  } catch {
    // Best-effort cleanup
  }
}

module.exports = {
  upload,
  multerErrorHandler,
  validateImageBuffer,
  validatePhotoFile,
  processAndSavePhoto,
  cleanupPhotos,
  detectImageType,
  MAX_FILE_SIZE,
  THUMB_SIZE,
  MAGIC_BYTES,
};
