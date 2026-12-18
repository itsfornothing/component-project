'use strict';

/**
 * Parses the SERVICE_AREA_BBOX environment variable.
 * Format: "minLng,minLat,maxLng,maxLat"
 * Default: "-180,-90,180,90" (whole world)
 *
 * @returns {{ minLng: number, minLat: number, maxLng: number, maxLat: number }}
 */
function parseBbox(raw) {
  if (!raw) {
    return { minLng: -180, minLat: -90, maxLng: 180, maxLat: 90 };
  }

  const parts = String(raw)
    .split(',')
    .map((p) => p.trim());
  const numberPattern = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;
  const numbers = parts.map(Number);
  if (
    parts.length !== 4 ||
    parts.some((p) => !numberPattern.test(p)) ||
    numbers.some((n) => !Number.isFinite(n))
  ) {
    throw new Error(
      `Invalid SERVICE_AREA_BBOX: "${raw}". Expected format: "minLng,minLat,maxLng,maxLat"`
    );
  }

  const [minLng, minLat, maxLng, maxLat] = numbers;

  if (minLng < -180 || maxLng > 180 || minLat < -90 || maxLat > 90) {
    throw new Error(
      `SERVICE_AREA_BBOX values out of range: "${raw}". Lng must be in [-180,180], lat in [-90,90]`
    );
  }

  if (minLng > maxLng || minLat > maxLat) {
    throw new Error(`SERVICE_AREA_BBOX min values must be <= max values: "${raw}"`);
  }

  return { minLng, minLat, maxLng, maxLat };
}

function loadConfig() {
  const required = ['GEO_DATABASE_URL', 'GEO_PORT', 'RABBITMQ_URL', 'AUTH_JWKS_URL'];
  const missing = required.filter((key) => !process.env[key]);
  if (missing.length > 0) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  }

  const bbox = parseBbox(process.env.SERVICE_AREA_BBOX);

  return {
    database: {
      url: process.env.GEO_DATABASE_URL,
    },
    port: parseInt(process.env.GEO_PORT, 10) || 3003,
    rabbitmq: {
      url: process.env.RABBITMQ_URL,
    },
    auth: {
      jwksUrl: process.env.AUTH_JWKS_URL,
    },
    bbox,
    nominatim: {
      baseUrl: process.env.NOMINATIM_BASE_URL || 'https://nominatim.openstreetmap.org',
      userAgent: process.env.NOMINATIM_USER_AGENT || 'CivicLink/1.0 (course project)',
    },
  };
}

module.exports = { loadConfig, parseBbox };
