'use strict';

const fs = require('fs');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');

/**
 * Load private key and generate kid
 * @param {string} privateKeyPath
 * @param {string} publicKeyPath
 * @returns {{ privateKey: string, publicKey: string, kid: string }}
 */
function loadKeys(privateKeyPath, publicKeyPath) {
  const privateKey = fs.readFileSync(privateKeyPath, 'utf8');
  const publicKey = fs.readFileSync(publicKeyPath, 'utf8');

  // Derive kid from SHA-256 thumbprint of public key DER
  const publicKeyDer = crypto.createPublicKey(publicKey).export({ type: 'spki', format: 'der' });
  const kid = crypto.createHash('sha256').update(publicKeyDer).digest('hex');

  return { privateKey, publicKey, kid };
}

/**
 * Sign a JWT token
 * @param {Object} payload - { sub, role, departmentId }
 * @param {string} privateKey
 * @param {string} kid
 * @returns {string} Signed JWT
 */
function signToken(payload, privateKey, kid) {
  return jwt.sign(payload, privateKey, {
    algorithm: 'RS256',
    expiresIn: '1h',
    keyid: kid,
  });
}

/**
 * Build JWKS response from public key
 * @param {string} publicKey - PEM format public key
 * @param {string} kid
 * @returns {Object} JWKS JSON
 */
function buildJWKS(publicKey, kid) {
  const keyObject = crypto.createPublicKey(publicKey);
  const jwk = keyObject.export({ format: 'jwk' });

  return {
    keys: [
      {
        kid,
        kty: jwk.kty,
        use: 'sig',
        alg: 'RS256',
        n: jwk.n,
        e: jwk.e,
      },
    ],
  };
}

module.exports = {
  loadKeys,
  signToken,
  buildJWKS,
};
