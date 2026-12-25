/**
 * Poll a function until it returns a truthy value or times out
 * @param {Function} fn - Async function that returns a truthy value when condition is met
 * @param {Object} options - Configuration options
 * @param {number} options.timeout - Maximum time to wait in milliseconds (default: 15000)
 * @param {number} options.interval - Time between polling attempts in milliseconds (default: 1000)
 * @returns {Promise<*>} - Resolves with the value returned by fn when truthy
 * @throws {Error} - Throws if timeout is reached before fn returns truthy
 */
async function waitFor(fn, { timeout = 15000, interval = 1000 } = {}) {
  const startTime = Date.now();

  while (Date.now() - startTime < timeout) {
    try {
      const result = await fn();
      if (result) {
        return result;
      }
    } catch (error) {
      // Ignore errors during polling, continue trying
    }

    await new Promise((resolve) => setTimeout(resolve, interval));
  }

  throw new Error(`waitFor timed out after ${timeout}ms`);
}

module.exports = { waitFor };
