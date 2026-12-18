'use strict';

const { processOnce } = require('@civic-link/event-contracts');
const userContactsRepo = require('../repositories/userContacts.repository');
const notificationsRepo = require('../repositories/notifications.repository');
const { renderTemplate } = require('./template.service');
const { sendEmail } = require('./email.service');
const { logger } = require('@civic-link/service-kit');

const log = logger('notification-service');

/**
 * Handle user.registered:
 *  1. Upsert user_contacts
 *  2. Insert a welcome notification
 *  3. Attempt email delivery
 *
 * @param {Object} params
 * @param {import('pg').Pool} params.pool
 * @param {Object} params.envelope
 * @param {Object} [params.transporter] - Optional nodemailer transporter (for tests)
 * @returns {Promise<{ result: 'processed'|'duplicate' }>}
 */
async function handleUserRegistered({ pool, envelope, transporter }) {
  const { userId, email, fullName, role, departmentId } = envelope.data;

  const result = await processOnce(pool, envelope, async (client) => {
    // 1. Upsert user_contacts
    await userContactsRepo.upsert(client, {
      userId,
      email,
      fullName: fullName || null,
      role,
      departmentId: departmentId || null,
      isActive: true,
      eventAt: envelope.occurredAt,
    });

    // 2. Insert welcome notification
    const title = 'Welcome to CivicLink';
    const body = `Your account has been created. You are registered as: ${role}.`;

    await notificationsRepo.insert(client, {
      recipientUserId: userId,
      type: 'user.registered',
      title,
      body,
      reportId: null,
      eventId: envelope.eventId,
    });
  });

  // 3. Attempt email delivery after the transaction commits (non-blocking)
  if (result === 'processed') {
    setImmediate(async () => {
      try {
        const body = renderTemplate('user.registered', {
          fullName: fullName || email,
          email,
          role,
        });

        const { success, attempts } = await sendEmail(
          {
            from: process.env.MAIL_FROM || 'no-reply@civiclink.local',
            to: email,
            subject: 'Welcome to CivicLink',
            text: body,
          },
          transporter
        );

        // Update the notification's email_status
        const { rows } = await pool.query(
          `SELECT id FROM notifications
           WHERE event_id = $1 AND recipient_user_id = $2`,
          [envelope.eventId, userId]
        );

        if (rows.length > 0) {
          const emailStatus = success ? 'sent' : 'failed';
          await notificationsRepo.updateEmailStatus(pool, rows[0].id, emailStatus, attempts);
        }
      } catch (err) {
        log.error({ err, eventId: envelope.eventId }, 'Failed to send welcome email');
      }
    });
  }

  return { result };
}

/**
 * Handle user.updated:
 *  1. Upsert user_contacts only when occurredAt > event_at
 *
 * @param {Object} params
 * @param {import('pg').Pool} params.pool
 * @param {Object} params.envelope
 * @returns {Promise<{ result: 'processed'|'duplicate' }>}
 */
async function handleUserUpdated({ pool, envelope }) {
  const { userId, email, fullName, role, departmentId, isActive } = envelope.data;

  const result = await processOnce(pool, envelope, async (client) => {
    await userContactsRepo.upsert(client, {
      userId,
      email,
      fullName: fullName || null,
      role,
      departmentId: departmentId || null,
      isActive: isActive !== undefined ? isActive : true,
      eventAt: envelope.occurredAt,
    });
  });

  return { result };
}

module.exports = { handleUserRegistered, handleUserUpdated };
