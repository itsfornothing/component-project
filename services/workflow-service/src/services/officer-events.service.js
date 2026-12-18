'use strict';

const { processOnce } = require('@civic-link/event-contracts');
const officerRepo = require('../repositories/officer.repository');

/**
 * Handle user.registered: if role = 'officer', upsert into local officers table.
 *
 * @param {Object} params
 * @param {import('pg').Pool} params.pool
 * @param {Object} params.envelope
 * @returns {Promise<{ result: 'processed'|'duplicate', upserted: boolean }>}
 */
async function handleUserRegistered({ pool, envelope }) {
  const { userId, role, departmentId } = envelope.data;

  // Only track officers
  if (role !== 'officer') {
    return { result: 'skipped', upserted: false };
  }

  let upserted = false;

  const result = await processOnce(pool, envelope, async (client) => {
    await officerRepo.upsert(client, {
      userId,
      departmentId: departmentId || null,
      isActive: true,
      eventAt: envelope.occurredAt,
    });
    upserted = true;
  });

  return { result, upserted };
}

/**
 * Handle user.updated: upsert officers row using the event's occurredAt as a staleness guard.
 * Sets is_active = false when the new role is not 'officer'.
 *
 * @param {Object} params
 * @param {import('pg').Pool} params.pool
 * @param {Object} params.envelope
 * @returns {Promise<{ result: 'processed'|'duplicate', upserted: boolean }>}
 */
async function handleUserUpdated({ pool, envelope }) {
  const { userId, role, departmentId, isActive } = envelope.data;

  // If neither officer nor was-previously-officer, nothing to do.
  // We upsert regardless so that an officer demoted to citizen gets is_active = false.
  const effectiveIsActive = role === 'officer' ? isActive : false;

  let upserted = false;

  const result = await processOnce(pool, envelope, async (client) => {
    await officerRepo.upsert(client, {
      userId,
      departmentId: departmentId || null,
      isActive: effectiveIsActive,
      eventAt: envelope.occurredAt,
    });
    upserted = true;
  });

  return { result, upserted };
}

module.exports = { handleUserRegistered, handleUserUpdated };
