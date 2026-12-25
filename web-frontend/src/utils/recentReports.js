/**
 * In-memory cache of the most recently loaded report list.
 * Pages write to it after loading reports; AppLayout reads it for the
 * Quick Actions RECENT section so no extra fetch is needed.
 */
let recentReports = [];
const listeners = new Set();

/**
 * Store the latest loaded reports (first 5 are shown in Quick Actions).
 * @param {Array} reports
 */
export function setRecentReports(reports) {
  recentReports = Array.isArray(reports) ? reports.slice(0, 5) : [];
  listeners.forEach((listener) => listener(recentReports));
}

/**
 * Get the currently cached recent reports.
 * @returns {Array}
 */
export function getRecentReports() {
  return recentReports;
}

/**
 * Subscribe to cache updates.
 * @param {(reports: Array) => void} listener
 * @returns {() => void} unsubscribe function
 */
export function subscribeRecentReports(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Clear the cached reports.
 */
export function clearRecentReports() {
  setRecentReports([]);
}
