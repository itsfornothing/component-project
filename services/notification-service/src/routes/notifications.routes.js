'use strict';

const express = require('express');
const { createNotificationsController } = require('../controllers/notifications.controller');

/**
 * @param {Object} deps
 * @param {import('pg').Pool} deps.pool
 * @param {Object} deps.auth
 */
function createNotificationsRoutes(deps) {
  const router = express.Router();
  const controller = createNotificationsController(deps);

  router.get('/', deps.auth.requireAuth([]), controller.list);
  router.get('/unread-count', deps.auth.requireAuth([]), controller.unreadCount);
  router.patch('/:id/read', deps.auth.requireAuth([]), controller.markRead);

  return router;
}

module.exports = { createNotificationsRoutes };
