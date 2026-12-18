'use strict';

const { buildJWKS } = require('../services/token.service');

/**
 * Serve JWKS endpoint
 */
function getJWKS(req, res, next) {
  try {
    const { keys } = req.deps;
    const jwks = buildJWKS(keys.publicKey, keys.kid);
    res.json(jwks);
  } catch (error) {
    next(error);
  }
}

module.exports = {
  getJWKS,
};
