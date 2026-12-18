'use strict';

const DELAYS_MS = [1000, 2000, 4000, 8000, 16000, 30000];

/**
 * Calls `fn()` and retries on failure using an exponential-backoff schedule.
 *
 * Delay sequence (ms): 1 000, 2 000, 4 000, 8 000, 16 000, then 30 000
 * indefinitely until `fn()` resolves.
 *
 * @param {() => Promise<any>} fn  Async factory/connect function
 * @returns {Promise<any>}  Resolves with whatever `fn()` returns
 */
async function connectWithBackoff(fn) {
  let attempt = 0;
  // eslint-disable-next-line no-constant-condition
  while (true) {
    try {
      return await fn();
    } catch (err) {
      const delayMs = DELAYS_MS[Math.min(attempt, DELAYS_MS.length - 1)];
      attempt++;
      // Allow callers that inject a logger to log via console; not required
      // by the spec but helpful when running in containers.
      console.error(
        `connectWithBackoff: attempt ${attempt} failed (${err.message}). Retrying in ${delayMs} ms…`
      );
      await sleep(delayMs);
    }
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

module.exports = { connectWithBackoff };
