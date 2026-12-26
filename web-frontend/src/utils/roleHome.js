/**
 * Where each role lands when it opens CivicLink or needs a safe way back.
 * Admin home is the report list so administrators can see work to assign.
 *
 * @param {string|undefined} role
 * @returns {string}
 */
export function roleHome(role) {
  if (role === 'officer') return '/queue';
  if (role === 'admin') return '/admin/reports';
  return '/dashboard';
}

/**
 * Action label for a primary "go home" button.
 *
 * @param {string|undefined} role
 * @returns {string}
 */
export function roleHomeActionLabel(role) {
  if (role === 'officer') return 'Go to my queue';
  if (role === 'admin') return 'Go to all reports';
  return 'Go to my reports';
}

/**
 * Label for a secondary "back" link on detail pages.
 *
 * @param {string|undefined} role
 * @returns {string}
 */
export function roleHomeBackLabel(role) {
  if (role === 'officer') return 'Back to my queue';
  if (role === 'admin') return 'Back to all reports';
  return 'Back to dashboard';
}

export default roleHome;
