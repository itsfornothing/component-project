'use strict';

/**
 * Insert a notification row. Uses ON CONFLICT DO NOTHING on the
 * (event_id, recipient_user_id) unique index so duplicate events are safe.
 *
 * @param {import('pg').PoolClient} client
 * @param {{ recipientUserId, type, title, body, reportId, eventId }} data
 * @returns {Promise<Object|null>} Inserted row or null when deduplicated
 */
async function insert(client, { recipientUserId, type, title, body, reportId, eventId }) {
  const { rows } = await client.query(
    `INSERT INTO notifications
       (recipient_user_id, type, title, body, report_id, event_id)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (event_id, recipient_user_id) WHERE event_id IS NOT NULL
       DO NOTHING
     RETURNING id, recipient_user_id, type, title, body, report_id, event_id,
               is_read, email_status, email_attempts, created_at`,
    [recipientUserId, type, title, body, reportId || null, eventId || null]
  );
  return rows.length > 0 ? rows[0] : null;
}

/**
 * Update email status and increment attempt counter for a notification.
 *
 * @param {import('pg').Pool|import('pg').PoolClient} client
 * @param {string} notificationId
 * @param {'pending'|'sent'|'failed'} emailStatus
 * @param {number} attempts - new total attempt count
 */
async function updateEmailStatus(client, notificationId, emailStatus, attempts) {
  await client.query(
    `UPDATE notifications
     SET email_status = $1, email_attempts = $2
     WHERE id = $3`,
    [emailStatus, attempts, notificationId]
  );
}

/**
 * Find notifications for retry: email_status IN ('pending','failed') AND email_attempts < 10.
 *
 * @param {import('pg').PoolClient} client
 * @param {number} limit
 */
async function findPendingForRetry(client, limit = 10) {
  const { rows } = await client.query(
    `SELECT id, recipient_user_id, type, title, body, report_id, event_id,
            email_status, email_attempts, created_at
     FROM notifications
     WHERE email_status IN ('pending', 'failed')
       AND email_attempts < 10
       AND created_at < NOW() - INTERVAL '30 seconds'
     FOR UPDATE SKIP LOCKED
     LIMIT $1`,
    [limit]
  );
  return rows;
}

/**
 * List notifications for a user, newest first.
 * @param {import('pg').Pool} pool
 * @param {string} userId
 * @param {{ page: number, limit: number }} pagination
 */
async function listForUser(pool, userId, { page = 1, limit = 20 } = {}) {
  const offset = (page - 1) * limit;
  const { rows } = await pool.query(
    `SELECT id, recipient_user_id, type, title, body, report_id, event_id,
            is_read, email_status, created_at
     FROM notifications
     WHERE recipient_user_id = $1
     ORDER BY created_at DESC
     LIMIT $2 OFFSET $3`,
    [userId, limit, offset]
  );
  return rows;
}

/**
 * Count unread notifications for a user.
 * @param {import('pg').Pool} pool
 * @param {string} userId
 */
async function countUnread(pool, userId) {
  const { rows } = await pool.query(
    `SELECT COUNT(*) AS count FROM notifications
     WHERE recipient_user_id = $1 AND is_read = FALSE`,
    [userId]
  );
  return parseInt(rows[0].count, 10);
}

/**
 * Mark a notification as read. Only marks it if it belongs to the given user.
 * Returns the updated row or null if not found / not owned.
 * @param {import('pg').Pool} pool
 * @param {string} notificationId
 * @param {string} userId
 */
async function markRead(pool, notificationId, userId) {
  const { rows } = await pool.query(
    `UPDATE notifications
     SET is_read = TRUE
     WHERE id = $1 AND recipient_user_id = $2
     RETURNING id`,
    [notificationId, userId]
  );
  return rows.length > 0 ? rows[0] : null;
}

module.exports = {
  insert,
  updateEmailStatus,
  findPendingForRetry,
  listForUser,
  countUnread,
  markRead,
};
