'use strict';

const { Router } = require('express');
const { createGeoController } = require('../controllers/geo.controller');

function createGeoRoutes(deps) {
  const router = Router();
  const controller = createGeoController(deps);

  // POST /geo/validate — no auth required (service-to-service)
  router.post('/validate', controller.validate);

  // GET /geo/nearby — any authenticated role
  router.get(
    '/nearby',
    deps.auth ? deps.auth.requireAuth([]) : (req, res, next) => next(),
    controller.nearby
  );

  // GET /geo/reverse — public (no auth)
  router.get('/reverse', controller.reverse);

  // GET /geo/markers — public (no auth)
  router.get('/markers', controller.markers);

  return router;
}

module.exports = { createGeoRoutes };
