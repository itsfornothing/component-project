/**
 * Extract a human-readable message from an Axios error.
 * Backend error bodies are `{ error: { code, message } }`; some endpoints
 * return a plain `{ message }` instead. Falls back to the provided text.
 *
 * @param {Object|null|undefined} error
 * @param {string} fallback
 * @returns {string}
 */
export function apiErrorMessage(error, fallback = 'Something went wrong. Please try again.') {
  const data = error && error.response && error.response.data;
  const message = (data && data.error && data.error.message) || (data && data.message) || null;
  return message || fallback;
}

/**
 * HTTP status of an Axios error, or 0 when the request never got a response.
 *
 * @param {Object|null|undefined} error
 * @returns {number}
 */
export function statusCode(error) {
  return (error && error.response && error.response.status) || 0;
}

export default apiErrorMessage;
