'use strict';

const { processOnce } = require('@civic-link/event-contracts');

/**
 * Handles report.submitted events.
 *
 * Upserts a row into report_locations with the report's spatial data.
 * On conflict (a status_changed arrived first), updates only the
 * spatial/metadata fields — status and status_event_at are NOT overwritten.
 *
 * @param {{ pool: import('pg').Pool, envelope: Object }} deps
 */
async function handleReportSubmitted({ pool, envelope }) {
  const { reportId, latitude, longitude, addressText, category } = envelope.data;

  await processOnce(pool, envelope, async (client) => {
    await client.query(
      `INSERT INTO report_locations
         (report_id, geom, address_text, category, status)
       VALUES
         ($1, ST_SetSRID(ST_MakePoint($3, $2), 4326)::geography, $4, $5, 'Submitted')
       ON CONFLICT (report_id) DO UPDATE
         SET geom         = EXCLUDED.geom,
             address_text = EXCLUDED.address_text,
             category     = EXCLUDED.category`,
      [reportId, latitude, longitude, addressText ?? null, category ?? null]
    );
  });
}

module.exports = { handleReportSubmitted };
