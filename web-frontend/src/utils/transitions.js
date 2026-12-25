/**
 * Client-side mirror of the workflow-service status state machine.
 * Kept in sync with `TRANSITIONS` in services/workflow-service/src/services/workflow.service.js.
 *
 * Submitted → [Assigned, Rejected]
 * Assigned  → [InProgress, Rejected]
 * InProgress→ [Resolved, Assigned]
 * Resolved / Rejected are terminal.
 */
export const TRANSITIONS = {
  Submitted: ['Assigned', 'Rejected'],
  Assigned: ['InProgress', 'Rejected'],
  InProgress: ['Resolved', 'Assigned'],
};

/**
 * Transitions valid from the given status. Terminal or unknown statuses
 * return an empty array (no transitions offered).
 *
 * @param {string} status
 * @returns {string[]}
 */
export function allowedTransitions(status) {
  const allowed = TRANSITIONS[status];
  return allowed ? [...allowed] : [];
}

/**
 * Whether a transition to `toStatus` requires a non-empty note
 * (Resolved and Rejected do; the workflow service enforces the same rule
 * with HTTP 422 NOTE_REQUIRED).
 *
 * @param {string} toStatus
 * @returns {boolean}
 */
export function requiresNote(toStatus) {
  return toStatus === 'Resolved' || toStatus === 'Rejected';
}

export default TRANSITIONS;
