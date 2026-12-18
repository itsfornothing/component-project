'use strict';

/**
 * Unit and middleware tests for src/services/photo.service.js
 *
 * Validates: Requirements 5.2, 5.3, 6.5, 30.3
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const express = require('express');
const request = require('supertest');
const sharp = require('sharp');
const { HttpError, errorHandler } = require('@civic-link/service-kit');
const {
  upload,
  multerErrorHandler,
  validateImageBuffer,
  validatePhotoFile,
  detectImageType,
  processAndSavePhoto,
  cleanupPhotos,
  MAX_FILE_SIZE,
  MAGIC_BYTES,
} = require('../src/services/photo.service');

// ---------------------------------------------------------------------------
// Helpers for creating test buffers
// ---------------------------------------------------------------------------

async function makeJpegBuffer() {
  return sharp({
    create: { width: 1, height: 1, channels: 3, background: { r: 255, g: 0, b: 0 } },
  })
    .jpeg()
    .toBuffer();
}

async function makePngBuffer() {
  return sharp({
    create: { width: 1, height: 1, channels: 3, background: { r: 255, g: 0, b: 0 } },
  })
    .png()
    .toBuffer();
}

function makeGifBuffer() {
  // GIF89a magic header + minimal padding
  return Buffer.concat([
    Buffer.from([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]), // GIF89a
    Buffer.alloc(100),
  ]);
}

function makePdfBuffer() {
  return Buffer.concat([Buffer.from('%PDF-1.4\n', 'ascii'), Buffer.alloc(100)]);
}

/**
 * Returns a JPEG with embedded EXIF including a GPS IFD (IFD3).
 */
async function makeJpegWithGpsExif() {
  const base = await sharp({
    create: { width: 10, height: 10, channels: 3, background: { r: 128, g: 128, b: 128 } },
  })
    .jpeg()
    .toBuffer();

  return sharp(base)
    .withExif({
      IFD0: { ImageDescription: 'GPS test image', Copyright: 'Test' },
      IFD3: {
        GPSLatitudeRef: 'N',
        GPSLatitude: '51/1 30/1 3230/100',
        GPSLongitudeRef: 'W',
        GPSLongitude: '0/1 7/1 4366/100',
      },
    })
    .jpeg()
    .toBuffer();
}

// ---------------------------------------------------------------------------
// Magic-byte detection tests
// ---------------------------------------------------------------------------

describe('detectImageType', () => {
  it('identifies a JPEG buffer by magic bytes FF D8 FF', async () => {
    const buf = await makeJpegBuffer();
    expect(buf[0]).toBe(0xff);
    expect(buf[1]).toBe(0xd8);
    expect(buf[2]).toBe(0xff);
    expect(detectImageType(buf)).toBe('jpeg');
  });

  it('identifies a PNG buffer by magic bytes 89 50 4E 47 0D 0A 1A 0A', async () => {
    const buf = await makePngBuffer();
    expect(buf.subarray(0, 8)).toEqual(
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    );
    expect(detectImageType(buf)).toBe('png');
  });

  it('returns null for a GIF buffer', () => {
    expect(detectImageType(makeGifBuffer())).toBeNull();
  });

  it('returns null for a PDF buffer', () => {
    expect(detectImageType(makePdfBuffer())).toBeNull();
  });

  it('returns null for an empty buffer', () => {
    expect(detectImageType(Buffer.alloc(0))).toBeNull();
  });

  it('returns null for a buffer shorter than the PNG signature', () => {
    expect(detectImageType(Buffer.from([0x89, 0x50, 0x4e, 0x47]))).toBeNull();
  });

  it('returns null for non-buffer input', () => {
    expect(detectImageType(null)).toBeNull();
    expect(detectImageType('not a buffer')).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// validateImageBuffer tests
// ---------------------------------------------------------------------------

describe('validateImageBuffer', () => {
  it('accepts a JPEG buffer without throwing', async () => {
    const buf = await makeJpegBuffer();
    expect(() => validateImageBuffer(buf)).not.toThrow();
    expect(validateImageBuffer(buf)).toBe('jpeg');
  });

  it('accepts a PNG buffer without throwing', async () => {
    const buf = await makePngBuffer();
    expect(() => validateImageBuffer(buf)).not.toThrow();
    expect(validateImageBuffer(buf)).toBe('png');
  });

  it('throws HttpError 422 for a GIF buffer', () => {
    try {
      validateImageBuffer(makeGifBuffer());
      throw new Error('expected validateImageBuffer to throw');
    } catch (err) {
      expect(err).toBeInstanceOf(HttpError);
      expect(err.status).toBe(422);
      expect(err.code).toBe('INVALID_FILE_TYPE');
    }
  });

  it('throws HttpError 422 for a PDF buffer', () => {
    try {
      validateImageBuffer(makePdfBuffer());
      throw new Error('expected validateImageBuffer to throw');
    } catch (err) {
      expect(err).toBeInstanceOf(HttpError);
      expect(err.status).toBe(422);
      expect(err.code).toBe('INVALID_FILE_TYPE');
    }
  });
});

// ---------------------------------------------------------------------------
// multerErrorHandler
// ---------------------------------------------------------------------------

describe('multerErrorHandler', () => {
  it('maps LIMIT_FILE_SIZE multer error to HTTP 422 FILE_TOO_LARGE', () => {
    const multerError = Object.assign(new Error('File too large'), {
      name: 'MulterError',
      code: 'LIMIT_FILE_SIZE',
      field: 'photo',
    });
    const next = jest.fn();

    multerErrorHandler(multerError, {}, {}, next);

    expect(next).toHaveBeenCalledTimes(1);
    const forwarded = next.mock.calls[0][0];
    expect(forwarded).toBeInstanceOf(HttpError);
    expect(forwarded.status).toBe(422);
    expect(forwarded.code).toBe('FILE_TOO_LARGE');
  });

  it('maps other MulterErrors to HTTP 400 MALFORMED_REQUEST', () => {
    const multerError = Object.assign(new Error('Unexpected field'), {
      name: 'MulterError',
      code: 'LIMIT_UNEXPECTED_FILE',
      field: 'image',
    });
    const next = jest.fn();

    multerErrorHandler(multerError, {}, {}, next);

    const forwarded = next.mock.calls[0][0];
    expect(forwarded).toBeInstanceOf(HttpError);
    expect(forwarded.status).toBe(400);
    expect(forwarded.code).toBe('MALFORMED_REQUEST');
  });

  it('maps busboy multipart parse errors to HTTP 400 MALFORMED_REQUEST', () => {
    for (const message of [
      'Multipart: Boundary not found',
      'Unexpected end of form',
      'Malformed part header',
    ]) {
      const next = jest.fn();
      multerErrorHandler(new Error(message), {}, {}, next);
      const forwarded = next.mock.calls[0][0];
      expect(forwarded).toBeInstanceOf(HttpError);
      expect(forwarded.status).toBe(400);
      expect(forwarded.code).toBe('MALFORMED_REQUEST');
    }
  });

  it('passes non-multer errors through unchanged', () => {
    const genericError = new Error('Something else');
    const next = jest.fn();
    multerErrorHandler(genericError, {}, {}, next);
    expect(next).toHaveBeenCalledWith(genericError);
  });

  it('passes through when err is falsy', () => {
    const next = jest.fn();
    multerErrorHandler(null, {}, {}, next);
    expect(next).toHaveBeenCalledWith(null);
  });
});

// ---------------------------------------------------------------------------
// Upload middleware chain — real multer limit envelope, magic bytes, error mapping
// ---------------------------------------------------------------------------

describe('upload middleware chain', () => {
  function buildApp() {
    const app = express();
    app.post(
      '/upload',
      upload.single('photo'),
      multerErrorHandler,
      validatePhotoFile,
      (req, res) => {
        res.json({ size: req.file.size, type: detectImageType(req.file.buffer) });
      }
    );
    app.use(errorHandler());
    return app;
  }

  it('accepts a JPEG through multer and magic-byte validation', async () => {
    const jpegBuf = await makeJpegBuffer();
    const res = await request(buildApp())
      .post('/upload')
      .attach('photo', jpegBuf, { filename: 'photo.jpg', contentType: 'image/jpeg' });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ size: jpegBuf.length, type: 'jpeg' });
  });

  it('accepts a PNG through multer and magic-byte validation', async () => {
    const pngBuf = await makePngBuffer();
    const res = await request(buildApp())
      .post('/upload')
      .attach('photo', pngBuf, { filename: 'photo.png', contentType: 'image/png' });

    expect(res.status).toBe(200);
    expect(res.body.type).toBe('png');
  });

  it('rejects a GIF upload with 422 INVALID_FILE_TYPE before the handler', async () => {
    const res = await request(buildApp())
      .post('/upload')
      .attach('photo', makeGifBuffer(), { filename: 'photo.gif', contentType: 'image/gif' });

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('INVALID_FILE_TYPE');
  });

  it('rejects a PDF upload with 422 INVALID_FILE_TYPE', async () => {
    const res = await request(buildApp())
      .post('/upload')
      .attach('photo', makePdfBuffer(), { filename: 'doc.pdf', contentType: 'application/pdf' });

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('INVALID_FILE_TYPE');
  });

  it('accepts a file of exactly 5 MB (boundary)', async () => {
    const boundaryBuf = Buffer.concat([MAGIC_BYTES.JPEG, Buffer.alloc(MAX_FILE_SIZE - 3)]);
    expect(boundaryBuf.length).toBe(MAX_FILE_SIZE);

    const res = await request(buildApp())
      .post('/upload')
      .attach('photo', boundaryBuf, { filename: 'photo.jpg', contentType: 'image/jpeg' });

    expect(res.status).toBe(200);
    expect(res.body.size).toBe(MAX_FILE_SIZE);
  });

  it('rejects a buffer 1 byte over 5 MB with 422 FILE_TOO_LARGE', async () => {
    const overBuf = Buffer.concat([MAGIC_BYTES.JPEG, Buffer.alloc(MAX_FILE_SIZE - 2)]);
    expect(overBuf.length).toBe(MAX_FILE_SIZE + 1);

    const res = await request(buildApp())
      .post('/upload')
      .attach('photo', overBuf, { filename: 'photo.jpg', contentType: 'image/jpeg' });

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('FILE_TOO_LARGE');
  });

  it('maps an unexpected multipart field to 400 instead of 500', async () => {
    const jpegBuf = await makeJpegBuffer();
    const res = await request(buildApp())
      .post('/upload')
      .attach('wrongField', jpegBuf, { filename: 'photo.jpg', contentType: 'image/jpeg' });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('MALFORMED_REQUEST');
  });
});

// ---------------------------------------------------------------------------
// processAndSavePhoto — EXIF stripping and file output
// ---------------------------------------------------------------------------

describe('processAndSavePhoto', () => {
  let tmpDir;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'issue-service-test-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('strips EXIF metadata (including GPS) from a JPEG after the sharp pipeline', async () => {
    const jpegWithExif = await makeJpegWithGpsExif();

    // Confirm the source buffer actually contains EXIF (IFD0 + GPS IFD3)
    const srcMeta = await sharp(jpegWithExif).metadata();
    expect(srcMeta.exif).toBeDefined();
    expect(srcMeta.exif.length).toBeGreaterThan(0);

    const reportId = 'test-report-exif-strip';
    await processAndSavePhoto(jpegWithExif, reportId, tmpDir);

    const originalPath = path.join(tmpDir, reportId, 'original.jpg');
    const thumbPath = path.join(tmpDir, reportId, 'thumb.jpg');
    expect(fs.existsSync(originalPath)).toBe(true);
    expect(fs.existsSync(thumbPath)).toBe(true);

    const originalMeta = await sharp(originalPath).metadata();
    const thumbMeta = await sharp(thumbPath).metadata();
    expect(originalMeta.format).toBe('jpeg');
    expect(originalMeta.exif).toBeUndefined();
    expect(originalMeta.orientation).toBeUndefined();
    expect(thumbMeta.exif).toBeUndefined();
    expect(thumbMeta.orientation).toBeUndefined();
  });

  it('writes both original.jpg and thumb.jpg to the report directory', async () => {
    const jpegBuf = await makeJpegBuffer();
    const reportId = 'test-report-files';

    const dir = await processAndSavePhoto(jpegBuf, reportId, tmpDir);

    expect(dir).toBe(path.join(tmpDir, reportId));
    expect(fs.existsSync(path.join(dir, 'original.jpg'))).toBe(true);
    expect(fs.existsSync(path.join(dir, 'thumb.jpg'))).toBe(true);
  });

  it('produces a 200×200 thumbnail', async () => {
    const jpegBuf = await makeJpegBuffer();
    const reportId = 'test-report-thumb';

    await processAndSavePhoto(jpegBuf, reportId, tmpDir);

    const thumbPath = path.join(tmpDir, reportId, 'thumb.jpg');
    const thumbMeta = await sharp(thumbPath).metadata();
    expect(thumbMeta.width).toBe(200);
    expect(thumbMeta.height).toBe(200);
  });

  it('processes a PNG input into JPEG files', async () => {
    const pngBuf = await makePngBuffer();
    const reportId = 'test-report-png';

    await processAndSavePhoto(pngBuf, reportId, tmpDir);

    const originalMeta = await sharp(path.join(tmpDir, reportId, 'original.jpg')).metadata();
    expect(originalMeta.format).toBe('jpeg');
    const thumbMeta = await sharp(path.join(tmpDir, reportId, 'thumb.jpg')).metadata();
    expect(thumbMeta.width).toBe(200);
    expect(thumbMeta.height).toBe(200);
  });

  it('rejects non-image magic bytes with 422 INVALID_FILE_TYPE', async () => {
    await expect(processAndSavePhoto(makeGifBuffer(), 'bad-type', tmpDir)).rejects.toMatchObject({
      status: 422,
      code: 'INVALID_FILE_TYPE',
    });
    expect(fs.existsSync(path.join(tmpDir, 'bad-type'))).toBe(false);
  });

  it('rejects a corrupt buffer with 422 INVALID_IMAGE and leaves no files behind', async () => {
    // Valid JPEG magic bytes followed by garbage that sharp cannot decode
    const corrupt = Buffer.concat([
      MAGIC_BYTES.JPEG,
      Buffer.from('not a real jpeg payload at all, just garbage bytes'),
    ]);

    await expect(processAndSavePhoto(corrupt, 'corrupt-jpeg', tmpDir)).rejects.toMatchObject({
      status: 422,
      code: 'INVALID_IMAGE',
    });
    expect(fs.existsSync(path.join(tmpDir, 'corrupt-jpeg'))).toBe(false);
  });

  it('refuses report ids containing path traversal sequences', async () => {
    const jpegBuf = await makeJpegBuffer();
    await expect(processAndSavePhoto(jpegBuf, '../escape', tmpDir)).rejects.toThrow(
      'Invalid reportId'
    );
    expect(fs.existsSync(path.join(tmpDir, '..', 'escape'))).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// cleanupPhotos
// ---------------------------------------------------------------------------

describe('cleanupPhotos', () => {
  let tmpDir;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'issue-service-cleanup-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('removes the report photo directory and is idempotent', async () => {
    const jpegBuf = await makeJpegBuffer();
    const reportId = 'test-cleanup';
    await processAndSavePhoto(jpegBuf, reportId, tmpDir);
    expect(fs.existsSync(path.join(tmpDir, reportId))).toBe(true);

    await cleanupPhotos(reportId, tmpDir);
    expect(fs.existsSync(path.join(tmpDir, reportId))).toBe(false);

    await expect(cleanupPhotos(reportId, tmpDir)).resolves.toBeUndefined();
  });

  it('ignores invalid report ids without deleting outside the uploads directory', async () => {
    const keepFile = path.join(tmpDir, 'keep.txt');
    fs.writeFileSync(keepFile, 'keep');

    await expect(cleanupPhotos('../', tmpDir)).resolves.toBeUndefined();
    expect(fs.existsSync(keepFile)).toBe(true);
  });
});
