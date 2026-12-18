'use strict';

/**
 * Reverse geocoding with Nominatim, rate-limited to 1 req/s via Bottleneck
 * and results cached in `geocode_cache`.
 *
 * Cache key: "${lat},${lng}" rounded to 5 decimal places.
 * On any error (network, timeout, non-200) the fallback string "${lat}, ${lng}"
 * is returned and NOT written to the cache.
 */

const Bottleneck = require('bottleneck');

// One limiter instance per process (module-level singleton)
const limiter = new Bottleneck({ minTime: 1000, maxConcurrent: 1 });

/**
 * @param {import('pg').Pool} pool
 * @param {Object} nominatim  - { baseUrl, userAgent }
 * @param {number} lat
 * @param {number} lng
 * @returns {Promise<string>}
 */
async function reverseGeocode(pool, nominatim, lat, lng) {
  const roundedLat = Math.round(lat * 1e5) / 1e5;
  const roundedLng = Math.round(lng * 1e5) / 1e5;
  const cacheKey = `${roundedLat},${roundedLng}`;

  // Check cache first
  const cached = await pool.query('SELECT response FROM geocode_cache WHERE key = $1', [cacheKey]);
  if (cached.rows.length > 0) {
    return cached.rows[0].response.display_name;
  }

  // On cache miss, call Nominatim (rate-limited). The 2-second timeout starts
  // when the request is actually dequeued, not while it waits in the queue.
  try {
    const url = `${nominatim.baseUrl}/reverse?format=json&lat=${lat}&lon=${lng}`;

    const response = await limiter.schedule(async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 2000);
      try {
        return await fetch(url, {
          headers: { 'User-Agent': nominatim.userAgent },
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timer);
      }
    });

    if (!response.ok) {
      // Non-2xx — fall back without caching
      return `${lat}, ${lng}`;
    }

    const data = await response.json();
    const displayName = data.display_name;

    if (!displayName) {
      return `${lat}, ${lng}`;
    }

    // Store in cache
    await pool.query(
      `INSERT INTO geocode_cache (key, response) VALUES ($1, $2)
       ON CONFLICT (key) DO NOTHING`,
      [cacheKey, JSON.stringify({ display_name: displayName })]
    );

    return displayName;
  } catch (_err) {
    // Any error (network, timeout, parse) → fallback, no cache
    return `${lat}, ${lng}`;
  }
}

module.exports = { reverseGeocode };
