/**
 * Maps report status enum values to display labels.
 * InProgress → "In Progress"; all others are passed through unchanged.
 *
 * @param {string} status
 * @returns {string}
 */
export function statusLabel(status) {
  if (status === 'InProgress') return 'In Progress';
  return status;
}

export default statusLabel;
