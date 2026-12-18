'use strict';

const { processOnce } = require('@civic-link/event-contracts');

/**
 * Handles report.status_changed events.
 *
 * Upserts a row into report_locations keyed on report_id.
 * When the row already exists the status and status_event_at are only
 * updated when the incoming event's occurredAt is strictly newer than the
 * stored status_event_at (or the stored value is NULL).
 *
 * This means a status_changed event arriving BEFORE the corresponding
 * report.submitted creates the row (with NULL geom/category) so it is
 * never silently lost. The later report.submitted fills in the missing fields
 * without touching status.
 *
 * @param {{ pool: import('pg').Pool, envelope: Object }} deps
 */
async function handleReportStatusChanged({ pool, envelope }) {
  const { reportId, toStatus } = envelope.data;
  const occurredAt = envelope.occurredAt;

  await processOnce(pool, envelope, async (client) => {
    await client.query(
      `INSERT INTO report_locations
         (report_id, status, status_event_at)
       VALUES
         ($1, $2, $3)
       ON CONFLICT (report_id) DO UPDATE
         SET status          = EXCLUDED.status,
             status_event_at = EXCLUDED.status_event_at
         WHERE report_locations.status_event_at IS NULL
            OR report_locations.status_event_at < EXCLUDED.status_event_at`,
      [reportId, toStatus, occurredAt]
    );
  });
}

module.exports = { handleReportStatusChanged };
