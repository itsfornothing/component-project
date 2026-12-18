'use strict';

const authService = require('../services/auth.service');

/**
 * POST /auth/register
 */
async function register(req, res, next) {
  try {
    const user = await authService.registerUser(req.deps.pool, req.body);
    res.status(201).json(user);
  } catch (error) {
    next(error);
  }
}

/**
 * POST /auth/login
 */
async function login(req, res, next) {
  try {
    const result = await authService.authenticateUser(req.deps.pool, req.deps.keys, req.body);
    res.json(result);
  } catch (error) {
    next(error);
  }
}

/**
 * GET /auth/me
 */
async function me(req, res, next) {
  try {
    const user = await authService.getUserProfile(req.deps.pool, req.user.sub);
    res.json(user);
  } catch (error) {
    next(error);
  }
}

module.exports = { register, login, me };
