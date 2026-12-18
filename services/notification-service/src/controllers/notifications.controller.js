'use strict';

const notificationsRepo = require('../repositories/notifications.repository');
const { HttpError } = require('@civic-link/service-kit');

/**
 * @param {Object} deps
 * @param {import('pg').Pool} deps.pool
 */
function createNotificationsController({ pool }) {
  /**
   * GET /notifications — list own notifications, newest first
   */
  async function list(req, res, next) {
    try {
      const userId = req.user.sub;
      const page = parseInt(req.query.page || '1', 10);
      const limit = Math.min(parseInt(req.query.limit || '20', 10), 100);

      const notifications = await notificationsRepo.listForUser(pool, userId, { page, limit });
      res.json({ notifications });
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /notifications/unread-count — count of unread notifications
   */
  async function unreadCount(req, res, next) {
    try {
      const userId = req.user.sub;
      const count = await notificationsRepo.countUnread(pool, userId);
      res.json({ count });
    } catch (err) {
      next(err);
    }
  }

  /**
   * PATCH /notifications/:id/read — mark a notification as read
   */
  async function markRead(req, res, next) {
    try {
      const userId = req.user.sub;
      const { id } = req.params;

      const updated = await notificationsRepo.markRead(pool, id, userId);
      if (!updated) {
        throw new HttpError(404, 'NOT_FOUND', 'Notification not found');
      }

      res.json({ success: true });
    } catch (err) {
      next(err);
    }
  }

  return { list, unreadCount, markRead };
}

module.exports = { createNotificationsController };
