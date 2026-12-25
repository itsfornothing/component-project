'use strict';

const { z } = require('zod');
const { HttpError } = require('@civic-link/service-kit');
const { validateCoordinates } = require('../services/validate.service');
const { reverseGeocode } = require('../services/reverse.service');
const { parseBbox } = require('../config');

// ---------------------------------------------------------------------------
// Schema: POST /geo/validate
// ---------------------------------------------------------------------------
const validateBodySchema = z.object({
  latitude: z.number({
    required_error: 'latitude is required',
    invalid_type_error: 'latitude must be a number',
  }),
  longitude: z.number({
    required_error: 'longitude is required',
    invalid_type_error: 'longitude must be a number',
  }),
});

// ---------------------------------------------------------------------------
// Schema: GET /geo/nearby
// ---------------------------------------------------------------------------
const nearbyQuerySchema = z.object({
  lat: z.preprocess(
    Number,
    z.number({ invalid_type_error: 'lat must be a number' }).finite('lat must be finite')
  ),
  lng: z.preprocess(
    Number,
    z.number({ invalid_type_error: 'lng must be a number' }).finite('lng must be finite')
  ),
  radius: z.preprocess(
    Number,
    z
      .number({ invalid_type_error: 'radius must be a number' })
      .finite('radius must be finite')
      .min(0, 'radius must be >= 0')
      .max(50000, 'radius must be <= 50000')
  ),
  limit: z.preprocess(
    (v) => (v === undefined ? 100 : Number(v)),
    z.number().int().positive().default(100)
  ),
});

// ---------------------------------------------------------------------------
// Schema: GET /geo/reverse
// ---------------------------------------------------------------------------
const reverseQuerySchema = z.object({
  lat: z.preprocess(
    Number,
    z.number({ invalid_type_error: 'lat must be a number' }).finite('lat must be finite')
  ),
  lng: z.preprocess(
    Number,
    z.number({ invalid_type_error: 'lng must be a number' }).finite('lng must be finite')
  ),
});

// ---------------------------------------------------------------------------
// Schema: GET /geo/markers
// ---------------------------------------------------------------------------
const markersQuerySchema = z.object({
  bbox: z.string().optional(),
  category: z.string().optional(),
  limit: z.preprocess(
    (v) => (v === undefined ? 500 : Number(v)),
    z.number().int().positive().max(500).default(500)
  ),
});

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------
function createGeoController(deps) {
  const { bbox, pool, config } = deps;
  const nominatim = (config && config.nominatim) || {
    baseUrl: 'https://nominatim.openstreetmap.org',
    userAgent: 'CivicLink/1.0 (course project)',
  };

  // -------------------------------------------------------------------------
  // POST /geo/validate
  // -------------------------------------------------------------------------
  async function validate(req, res, next) {
    try {
      const parsed = validateBodySchema.safeParse(req.body);
      if (!parsed.success) {
        throw new HttpError(422, 'VALIDATION_ERROR', parsed.error.errors[0].message);
      }

      const { latitude, longitude } = parsed.data;
      const result = validateCoordinates(latitude, longitude, bbox);
      return res.json(result);
    } catch (err) {
      next(err);
    }
  }

  // -------------------------------------------------------------------------
  // GET /geo/nearby
  // -------------------------------------------------------------------------
  async function nearby(req, res, next) {
    try {
      const parsed = nearbyQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        throw new HttpError(422, 'VALIDATION_ERROR', parsed.error.errors[0].message);
      }

      const { lat, lng, radius, limit } = parsed.data;

      const result = await pool.query(
        `SELECT
           report_id    AS "reportId",
           ST_Y(geom::geometry) AS latitude,
           ST_X(geom::geometry) AS longitude,
           address_text AS "addressText",
           category,
           status,
           created_at   AS "createdAt"
         FROM report_locations
         WHERE geom IS NOT NULL
           AND ST_DWithin(
               geom,
               ST_SetSRID(ST_MakePoint($2, $1), 4326)::geography,
               $3
             )
         LIMIT $4`,
        [lat, lng, radius, limit]
      );

      return res.json({ results: result.rows });
    } catch (err) {
      next(err);
    }
  }

  // -------------------------------------------------------------------------
  // GET /geo/reverse
  // -------------------------------------------------------------------------
  async function reverse(req, res, next) {
    try {
      const parsed = reverseQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        throw new HttpError(422, 'VALIDATION_ERROR', parsed.error.errors[0].message);
      }

      const { lat, lng } = parsed.data;
      const address = await reverseGeocode(pool, nominatim, lat, lng);
      return res.json({ address });
    } catch (err) {
      next(err);
    }
  }

  // -------------------------------------------------------------------------
  // GET /geo/markers
  // -------------------------------------------------------------------------
  async function markers(req, res, next) {
    try {
      const parsed = markersQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        throw new HttpError(422, 'VALIDATION_ERROR', parsed.error.errors[0].message);
      }

      const { bbox: bboxParam, category, limit } = parsed.data;

      const params = [];
      const conditions = ['geom IS NOT NULL', "status <> 'Rejected'"];

      if (bboxParam) {
        // Parse bbox: minLng,minLat,maxLng,maxLat
        let parsedBbox;
        try {
          parsedBbox = parseBbox(bboxParam);
        } catch (_e) {
          throw new HttpError(422, 'VALIDATION_ERROR', 'Invalid bbox parameter');
        }
        params.push(parsedBbox.minLng, parsedBbox.minLat, parsedBbox.maxLng, parsedBbox.maxLat);
        conditions.push(
          `ST_Intersects(geom, ST_MakeEnvelope($${params.length - 3}, $${params.length - 2}, $${params.length - 1}, $${params.length}, 4326)::geography)`
        );
      }

      if (category) {
        params.push(category);
        conditions.push(`category = $${params.length}`);
      }

      params.push(limit);
      const limitParam = params.length;

      const sql = `
        SELECT
          report_id    AS "reportId",
          ST_Y(geom::geometry) AS latitude,
          ST_X(geom::geometry) AS longitude,
          status,
          category
        FROM report_locations
        WHERE ${conditions.join(' AND ')}
        LIMIT $${limitParam}`;

      const result = await pool.query(sql, params);
      return res.json({ markers: result.rows });
    } catch (err) {
      next(err);
    }
  }

  return { validate, nearby, reverse, markers };
}

module.exports = { createGeoController };
