'use strict';

const departmentsService = require('../services/departments.service');

/**
 * GET /departments
 */
async function listDepartments(req, res, next) {
  try {
    const departments = await departmentsService.listDepartments(req.deps.pool);
    res.json({ departments });
  } catch (error) {
    next(error);
  }
}

/**
 * POST /departments
 */
async function createDepartment(req, res, next) {
  try {
    const dept = await departmentsService.createDepartment(req.deps.pool, req.body);
    res.status(201).json(dept);
  } catch (error) {
    next(error);
  }
}

/**
 * PATCH /departments/:id
 */
async function updateDepartment(req, res, next) {
  try {
    const dept = await departmentsService.updateDepartment(
      req.deps.pool,
      req.params.id,
      req.body
    );
    res.json(dept);
  } catch (error) {
    next(error);
  }
}

/**
 * DELETE /departments/:id
 */
async function deleteDepartment(req, res, next) {
  try {
    await departmentsService.deleteDepartment(req.deps.pool, req.params.id);
    res.json({ message: 'Department deleted successfully' });
  } catch (error) {
    next(error);
  }
}

module.exports = { listDepartments, createDepartment, updateDepartment, deleteDepartment };
