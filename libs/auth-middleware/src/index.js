const jwt = require('jsonwebtoken');
const jwksClient = require('jwks-rsa');

/**
 * Creates an authentication middleware factory
 * @param {Object} options
 * @param {string} options.jwksUri - JWKS endpoint URL (defaults to process.env.AUTH_JWKS_URL)
 * @param {Function} options.getKey - Optional function to retrieve signing key (for testing)
 * @returns {Object} Object containing requireAuth middleware factory
 */
function createAuth({ jwksUri = process.env.AUTH_JWKS_URL, getKey } = {}) {
  let client;

  // If no getKey is provided, create a jwks-rsa client
  if (!getKey) {
    if (!jwksUri) {
      throw new Error('jwksUri is required when getKey is not provided');
    }
    client = jwksClient({
      jwksUri,
      cache: true,
      cacheMaxAge: 600000, // 10 minutes
      rateLimit: true,
    });
  }

  // Function to get the signing key
  const getSigningKey =
    getKey ||
    ((header, callback) => {
      client.getSigningKey(header.kid, (err, key) => {
        if (err) {
          return callback(err);
        }
        const signingKey = key.getPublicKey();
        callback(null, signingKey);
      });
    });

  /**
   * Creates middleware that requires authentication and optionally specific roles
   * @param {string[]} roles - Array of allowed roles (empty array allows any role)
   * @returns {Function} Express middleware
   */
  function requireAuth(roles = []) {
    return (req, res, next) => {
      const authHeader = req.headers.authorization;

      // Check for missing Authorization header
      if (!authHeader) {
        return res.status(401).json({
          error: {
            code: 'MISSING_TOKEN',
            message: 'Authorization header is required',
          },
        });
      }

      // Extract token from "Bearer <token>" format
      const parts = authHeader.split(' ');
      if (parts.length !== 2 || parts[0] !== 'Bearer') {
        return res.status(401).json({
          error: {
            code: 'MALFORMED_TOKEN',
            message: 'Authorization header must be in format: Bearer <token>',
          },
        });
      }

      const token = parts[1];

      // Verify the token
      jwt.verify(
        token,
        getSigningKey,
        {
          algorithms: ['RS256'], // Only allow RS256
        },
        (err, decoded) => {
          if (err) {
            // Handle specific JWT errors
            if (err.name === 'TokenExpiredError') {
              return res.status(401).json({
                error: {
                  code: 'TOKEN_EXPIRED',
                  message: 'Token has expired',
                },
              });
            }
            if (err.name === 'JsonWebTokenError') {
              return res.status(401).json({
                error: {
                  code: 'INVALID_TOKEN',
                  message: 'Token is invalid',
                },
              });
            }
            // Generic error
            return res.status(401).json({
              error: {
                code: 'INVALID_TOKEN',
                message: 'Token verification failed',
              },
            });
          }

          // Check role if roles are specified
          if (roles.length > 0 && !roles.includes(decoded.role)) {
            return res.status(403).json({
              error: {
                code: 'FORBIDDEN',
                message: 'Insufficient permissions',
              },
            });
          }

          // Set user on request
          req.user = {
            sub: decoded.sub,
            role: decoded.role,
            departmentId: decoded.departmentId,
          };

          next();
        }
      );
    };
  }

  return { requireAuth };
}

module.exports = { createAuth };
