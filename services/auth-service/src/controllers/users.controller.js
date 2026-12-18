'use strict';

const usersService = require('../services/users.service');

/**
 * GET /users
 */
async function listUsers(req, res, next) {
  try {
    const result = await usersService.listUsers(req.deps.pool, req.query);
    res.json(result);
  } catch (error) {
    next(error);
  }
}

/**
 * POST /users
 */
async function createUser(req, res, next) {
  try {
    const user = await usersService.createUser(req.deps.pool, req.body);
    res.status(201).json(user);
  } catch (error) {
    next(error);
  }
}

/**
 * PATCH /users/:id
 */
async function updateUser(req, res, next) {
  try {
    const user = await usersService.updateUser(req.deps.pool, req.params.id, req.body);
    res.json(user);
  } catch (error) {
    next(error);
  }
}

module.exports = { listUsers, createUser, updateUser };
