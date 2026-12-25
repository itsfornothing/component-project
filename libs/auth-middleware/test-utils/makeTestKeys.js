const crypto = require('crypto');
const jwt = require('jsonwebtoken');

/**
 * Generates an RSA key pair for testing purposes
 * @returns {Object} Object with signToken and getKey functions
 */
function makeTestKeys() {
  // Generate RSA-2048 key pair
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: {
      type: 'spki',
      format: 'pem',
    },
    privateKeyEncoding: {
      type: 'pkcs8',
      format: 'pem',
    },
  });

  const publicKeyDer = crypto.createPublicKey(publicKey).export({ type: 'spki', format: 'der' });
  const kid = crypto.createHash('sha256').update(publicKeyDer).digest('hex');
  const jwk = crypto.createPublicKey(publicKey).export({ format: 'jwk' });

  /**
   * Signs a token with the generated private key
   * @param {Object} claims - JWT claims to include
   * @param {Object} opts - Additional JWT options (e.g., expiresIn)
   * @returns {string} Signed JWT
   */
  function signToken(claims, opts = {}) {
    return jwt.sign(claims, privateKey, {
      algorithm: 'RS256',
      keyid: kid,
      ...opts,
    });
  }

  /**
   * Returns the public key for verification (compatible with jsonwebtoken's getKey callback)
   * @param {Object} header - JWT header (unused, but required for compatibility)
   * @param {Function} callback - Callback function(err, key)
   */
  function getKey(header, callback) {
    callback(null, publicKey);
  }

  return {
    signToken,
    getKey,
    publicKey,
    kid,
    jwks: {
      keys: [{ ...jwk, use: 'sig', alg: 'RS256', kid }],
    },
  };
}

module.exports = { makeTestKeys };
