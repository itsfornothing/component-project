'use strict';

const { z } = require('zod');
const notificationsRepo = require('../repositories/notifications.repository');
const { HttpError } = require('@civic-link/service-kit');

const listQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(1000000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

const notificationIdSchema = z.string().uuid();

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
      const { page, limit } = listQuerySchema.parse(req.query || {});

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
      const parsedId = notificationIdSchema.safeParse(req.params.id);
      if (!parsedId.success) {
        throw new HttpError(422, 'VALIDATION_ERROR', 'id: Invalid uuid');
      }

      const updated = await notificationsRepo.markRead(pool, parsedId.data, userId);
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
