'use strict';

/**
 * Validates latitude/longitude coordinates against allowed ranges and a
 * configurable service-area bounding box.
 *
 * @param {number} latitude
 * @param {number} longitude
 * @param {{ minLng: number, minLat: number, maxLng: number, maxLat: number }} bbox
 * @returns {{ valid: boolean, reason?: string }}
 */
function validateCoordinates(latitude, longitude, bbox) {
  // Check raw coordinate range first. Non-numeric / non-finite values are
  // rejected here too, so the function never reports `{ valid: true }` from
  // comparisons against NaN (all comparisons with NaN are false).
  if (
    typeof latitude !== 'number' ||
    typeof longitude !== 'number' ||
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180
  ) {
    return { valid: false, reason: 'coordinate out of range' };
  }

  // Check against service-area bounding box
  if (
    latitude < bbox.minLat ||
    latitude > bbox.maxLat ||
    longitude < bbox.minLng ||
    longitude > bbox.maxLng
  ) {
    return { valid: false, reason: 'outside service area' };
  }

  return { valid: true };
}

module.exports = { validateCoordinates };
