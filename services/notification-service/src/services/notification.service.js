'use strict';

const { processOnce } = require('@civic-link/event-contracts');
const userContactsRepo = require('../repositories/userContacts.repository');
const notificationsRepo = require('../repositories/notifications.repository');
const { renderTemplate } = require('./template.service');
const { sendEmail } = require('./email.service');
const { logger } = require('@civic-link/service-kit');

const log = logger('notification-service');

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

/**
 * Attempt email delivery for a single notification row after the transaction
 * commits. Looks up recipient email from user_contacts; if absent, leaves
 * email_status = 'pending'. Never throws — errors are logged only.
 *
 * @param {import('pg').Pool} pool
 * @param {string} notificationId
 * @param {string} recipientUserId
 * @param {{ from: string, subject: string, text: string }} mailOpts
 * @param {Object} [transporter]
 */
async function _deliverOne(pool, notificationId, recipientUserId, mailOpts, transporter) {
  try {
    const contact = await userContactsRepo.findById(pool, recipientUserId);
    if (!contact) {
      // Contact not yet in user_contacts — leave email_status = 'pending'
      log.warn(
        { notificationId, recipientUserId },
        'No contact found; email left pending for retry'
      );
      return;
    }

    const { success, attempts } = await sendEmail({ ...mailOpts, to: contact.email }, transporter);

    const emailStatus = success ? 'sent' : 'failed';
    await notificationsRepo.updateEmailStatus(pool, notificationId, emailStatus, attempts);
  } catch (err) {
    log.error({ err, notificationId }, 'Unexpected error during email delivery');
  }
}

// ---------------------------------------------------------------------------
// report.submitted handler
// ---------------------------------------------------------------------------

/**
 * Handle report.submitted:
 *  1. processOnce guard
 *  2. Insert citizen notification
 *  3. Attempt email delivery after commit
 *
 * @param {Object} params
 * @param {import('pg').Pool} params.pool
 * @param {Object} params.envelope
 * @param {Object} [params.transporter]
 * @returns {Promise<{ result: 'processed'|'duplicate' }>}
 */
async function handleReportSubmitted({ pool, envelope, transporter }) {
  const { reportId, citizenId, category, title } = envelope.data;

  let insertedId = null;

  const result = await processOnce(pool, envelope, async (client) => {
    // Record report→citizen mapping for later status_changed events
    await client.query(
      `INSERT INTO report_citizen_map (report_id, citizen_id)
       VALUES ($1, $2)
       ON CONFLICT (report_id) DO NOTHING`,
      [reportId, citizenId]
    );

    const title_ = 'Report Submitted';
    const body = `Your report "${title}" (ID: ${reportId}) has been submitted in category: ${category}.`;

    const row = await notificationsRepo.insert(client, {
      recipientUserId: citizenId,
      type: 'report.submitted',
      title: title_,
      body,
      reportId,
      eventId: envelope.eventId,
    });

    if (row) insertedId = row.id;
  });

  if (result === 'processed' && insertedId) {
    setImmediate(async () => {
      try {
        const contact = await userContactsRepo.findById(pool, citizenId);
        const emailBody = renderTemplate('report.submitted', {
          fullName: contact ? contact.full_name || contact.email : citizenId,
          reportId,
          title,
          category,
        });

        await _deliverOne(
          pool,
          insertedId,
          citizenId,
          {
            from: process.env.MAIL_FROM || 'no-reply@civiclink.local',
            subject: 'Report Submitted',
            text: emailBody,
          },
          transporter
        );
      } catch (err) {
        log.error({ err, eventId: envelope.eventId }, 'Failed to deliver report.submitted email');
      }
    });
  }

  return { result };
}

// ---------------------------------------------------------------------------
// report.assigned handler
// ---------------------------------------------------------------------------

/**
 * Handle report.assigned:
 *  1. processOnce guard
 *  2. Insert citizen notification
 *  3. If officerId present → insert officer notification; else fan-out to all
 *     active officers in the department
 *  4. Attempt delivery for each after commit
 *
 * @param {Object} params
 * @param {import('pg').Pool} params.pool
 * @param {Object} params.envelope
 * @param {Object} [params.transporter]
 * @returns {Promise<{ result: 'processed'|'duplicate' }>}
 */
async function handleReportAssigned({ pool, envelope, transporter }) {
  const { reportId, citizenId, departmentId, departmentName, officerId } = envelope.data;

  const inserted = []; // { id, recipientUserId }

  const result = await processOnce(pool, envelope, async (client) => {
    // Record report→citizen mapping (may already exist from report.submitted)
    await client.query(
      `INSERT INTO report_citizen_map (report_id, citizen_id)
       VALUES ($1, $2)
       ON CONFLICT (report_id) DO NOTHING`,
      [reportId, citizenId]
    );

    // Citizen notification
    const citizenBody = `Your report (ID: ${reportId}) has been assigned to ${departmentName}.`;
    const citizenRow = await notificationsRepo.insert(client, {
      recipientUserId: citizenId,
      type: 'report.assigned',
      title: 'Report Assigned',
      body: citizenBody,
      reportId,
      eventId: envelope.eventId,
    });
    if (citizenRow)
      inserted.push({ id: citizenRow.id, recipientUserId: citizenId, role: 'citizen' });

    if (officerId) {
      // Single officer notification
      const officerBody = `A report (ID: ${reportId}) in category has been assigned to you in ${departmentName}.`;
      const officerRow = await notificationsRepo.insert(client, {
        recipientUserId: officerId,
        type: 'report.assigned',
        title: 'Report Assigned to You',
        body: officerBody,
        reportId,
        // Distinct eventId per recipient so the unique index allows both rows
        eventId: `${envelope.eventId}:officer:${officerId}`,
      });
      if (officerRow)
        inserted.push({
          id: officerRow.id,
          recipientUserId: officerId,
          role: 'officer',
          isSpecific: true,
        });
    } else {
      // Fan-out to all active officers in the department
      const officers = await userContactsRepo.findActiveOfficersByDepartment(client, departmentId);
      for (const officer of officers) {
        const officerBody = `A report (ID: ${reportId}) in ${departmentName} has been assigned to your department.`;
        const officerRow = await notificationsRepo.insert(client, {
          recipientUserId: officer.user_id,
          type: 'report.assigned',
          title: 'Report Assigned to Your Department',
          body: officerBody,
          reportId,
          eventId: `${envelope.eventId}:officer:${officer.user_id}`,
        });
        if (officerRow)
          inserted.push({
            id: officerRow.id,
            recipientUserId: officer.user_id,
            role: 'officer',
            isSpecific: false,
          });
      }
    }
  });

  if (result === 'processed') {
    setImmediate(async () => {
      for (const item of inserted) {
        try {
          if (item.role === 'citizen') {
            const contact = await userContactsRepo.findById(pool, item.recipientUserId);
            const emailBody = renderTemplate('report.assigned.citizen', {
              fullName: contact ? contact.full_name || contact.email : item.recipientUserId,
              reportId,
              category: envelope.data.category || 'N/A',
              departmentName,
            });
            await _deliverOne(
              pool,
              item.id,
              item.recipientUserId,
              {
                from: process.env.MAIL_FROM || 'no-reply@civiclink.local',
                subject: 'Your Report Has Been Assigned',
                text: emailBody,
              },
              transporter
            );
          } else {
            const contact = await userContactsRepo.findById(pool, item.recipientUserId);
            const officerLine = item.isSpecific ? ' and assigned to you personally' : '';
            const emailBody = renderTemplate('report.assigned.officer', {
              fullName: contact ? contact.full_name || contact.email : item.recipientUserId,
              reportId,
              category: envelope.data.category || 'N/A',
              departmentName,
              officerLine,
            });
            await _deliverOne(
              pool,
              item.id,
              item.recipientUserId,
              {
                from: process.env.MAIL_FROM || 'no-reply@civiclink.local',
                subject: 'Report Assigned',
                text: emailBody,
              },
              transporter
            );
          }
        } catch (err) {
          log.error(
            { err, notificationId: item.id, eventId: envelope.eventId },
            'Failed to deliver report.assigned email'
          );
        }
      }
    });
  }

  return { result };
}

// ---------------------------------------------------------------------------
// report.status_changed handler
// ---------------------------------------------------------------------------

/**
 * Handle report.status_changed:
 *  1. processOnce guard
 *  2. If viaAssignment = true → skip citizen notification entirely
 *  3. Otherwise insert citizen notification and attempt delivery
 *
 * @param {Object} params
 * @param {import('pg').Pool} params.pool
 * @param {Object} params.envelope
 * @param {Object} [params.transporter]
 * @returns {Promise<{ result: 'processed'|'duplicate', skipped?: boolean }>}
 */
async function handleReportStatusChanged({ pool, envelope, transporter }) {
  const {
    reportId,
    citizenId: payloadCitizenId,
    fromStatus,
    toStatus,
    note,
    viaAssignment,
  } = envelope.data;

  // viaAssignment = true → suppress citizen notification (payload-based, not order-dependent)
  if (viaAssignment) {
    // Still run processOnce so the event is marked processed (idempotency)
    const result = await processOnce(pool, envelope, async () => {});
    return { result, skipped: true };
  }

  // New events carry citizenId in the payload. Fall back to the legacy
  // report_citizen_map for events produced before the schema change.
  let citizenId = payloadCitizenId || null;
  let insertedId = null;

  const result = await processOnce(pool, envelope, async (client) => {
    if (!citizenId) {
      const { rows: mapRows } = await client.query(
        'SELECT citizen_id FROM report_citizen_map WHERE report_id = $1',
        [reportId]
      );
      if (mapRows.length === 0) {
        // Throwing rolls back processOnce, so the event is retried by the
        // consumer instead of being marked processed and silently dropped.
        throw new Error(`report.status_changed: citizenId unavailable for report ${reportId}`);
      }
      citizenId = mapRows[0].citizen_id;
    }

    const title = 'Report Status Updated';
    const body = `The status of your report (ID: ${reportId}) has changed from ${fromStatus} to ${toStatus}.${note ? ` Note: ${note}` : ''}`;

    const row = await notificationsRepo.insert(client, {
      recipientUserId: citizenId,
      type: 'report.status_changed',
      title,
      body,
      reportId,
      eventId: envelope.eventId,
    });

    if (row) insertedId = row.id;
  });

  if (result === 'processed' && insertedId) {
    setImmediate(async () => {
      try {
        const contact = await userContactsRepo.findById(pool, citizenId);
        const noteLine = note ? `\nNote: ${note}` : '';
        const emailBody = renderTemplate('report.status_changed', {
          fullName: contact ? contact.full_name || contact.email : citizenId,
          reportId,
          category: envelope.data.category || 'N/A',
          fromStatus,
          toStatus,
          noteLine,
        });

        await _deliverOne(
          pool,
          insertedId,
          citizenId,
          {
            from: process.env.MAIL_FROM || 'no-reply@civiclink.local',
            subject: `Report Status: ${toStatus}`,
            text: emailBody,
          },
          transporter
        );
      } catch (err) {
        log.error(
          { err, eventId: envelope.eventId },
          'Failed to deliver report.status_changed email'
        );
      }
    });
  }

  return { result };
}

// ---------------------------------------------------------------------------
// Background retry job
// ---------------------------------------------------------------------------

/**
 * Retry pending/failed email notifications. Called every 60 s from server.js.
 * Runs one delivery attempt per row, up to `limit` rows per run.
 *
 * @param {import('pg').Pool} pool
 * @param {Object} [transporter]
 * @param {number} [limit=10]
 */
async function retryPendingEmails(pool, transporter, limit = 10) {
  const client = await pool.connect();
  let rows;
  try {
    await client.query('BEGIN');
    rows = await notificationsRepo.findPendingForRetry(client, limit);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    log.error({ err }, 'Failed to fetch notifications for retry');
    return;
  } finally {
    client.release();
  }

  for (const row of rows) {
    try {
      const contact = await userContactsRepo.findById(pool, row.recipient_user_id);
      if (!contact) continue; // still no contact — stay pending

      // Retry job performs exactly one attempt per row per run.
      const { success } = await sendEmail(
        {
          from: process.env.MAIL_FROM || 'no-reply@civiclink.local',
          to: contact.email,
          subject: `Notification: ${row.title}`,
          text: row.body,
        },
        transporter,
        1
      );

      const emailStatus = success ? 'sent' : 'failed';
      const newAttempts = row.email_attempts + 1;
      await notificationsRepo.updateEmailStatus(pool, row.id, emailStatus, newAttempts);
    } catch (err) {
      log.error({ err, notificationId: row.id }, 'Error during retry delivery');
    }
  }
}

module.exports = {
  handleReportSubmitted,
  handleReportAssigned,
  handleReportStatusChanged,
  retryPendingEmails,
};
