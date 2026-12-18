const { createAuth } = require('../src/index');
const { makeTestKeys } = require('../test-utils/makeTestKeys');
const jwt = require('jsonwebtoken');

describe('Auth Middleware', () => {
  let testKeys;
  let auth;

  beforeEach(() => {
    testKeys = makeTestKeys();
    auth = createAuth({ getKey: testKeys.getKey });
  });

  describe('Valid token with matching role', () => {
    it('should pass authentication and set req.user', (done) => {
      const claims = {
        sub: 'user-123',
        role: 'admin',
        departmentId: 'dept-456',
      };
      const token = testKeys.signToken(claims, { expiresIn: '1h' });

      const req = {
        headers: {
          authorization: `Bearer ${token}`,
        },
      };
      const res = {
        status: jest.fn().mockReturnThis(),
        json: jest.fn(),
      };
      const next = jest.fn();

      const middleware = auth.requireAuth(['admin']);
      middleware(req, res, next);

      // Give jwt.verify callback time to execute
      setImmediate(() => {
        expect(next).toHaveBeenCalledTimes(1);
        expect(req.user).toEqual({
          sub: 'user-123',
          role: 'admin',
          departmentId: 'dept-456',
        });
        expect(res.status).not.toHaveBeenCalled();
        done();
      });
    });

    it('should pass when no roles are specified', (done) => {
      const claims = {
        sub: 'user-123',
        role: 'citizen',
        departmentId: null,
      };
      const token = testKeys.signToken(claims, { expiresIn: '1h' });

      const req = {
        headers: {
          authorization: `Bearer ${token}`,
        },
      };
      const res = {
        status: jest.fn().mockReturnThis(),
        json: jest.fn(),
      };
      const next = jest.fn();

      const middleware = auth.requireAuth();
      middleware(req, res, next);

      setImmediate(() => {
        expect(next).toHaveBeenCalledTimes(1);
        expect(req.user).toEqual({
          sub: 'user-123',
          role: 'citizen',
          departmentId: null,
        });
        done();
      });
    });
  });

  describe('Expired token', () => {
    it('should return 401', (done) => {
      const claims = {
        sub: 'user-123',
        role: 'admin',
        departmentId: 'dept-456',
      };
      // Token that expired 1 hour ago
      const token = testKeys.signToken(claims, { expiresIn: '-1h' });

      const req = {
        headers: {
          authorization: `Bearer ${token}`,
        },
      };
      const res = {
        status: jest.fn().mockReturnThis(),
        json: jest.fn(),
      };
      const next = jest.fn();

      const middleware = auth.requireAuth(['admin']);
      middleware(req, res, next);

      setImmediate(() => {
        expect(res.status).toHaveBeenCalledWith(401);
        expect(res.json).toHaveBeenCalledWith({
          error: {
            code: 'TOKEN_EXPIRED',
            message: 'Token has expired',
          },
        });
        expect(next).not.toHaveBeenCalled();
        done();
      });
    });
  });

  describe('Wrong role', () => {
    it('should return 403', (done) => {
      const claims = {
        sub: 'user-123',
        role: 'citizen',
        departmentId: null,
      };
      const token = testKeys.signToken(claims, { expiresIn: '1h' });

      const req = {
        headers: {
          authorization: `Bearer ${token}`,
        },
      };
      const res = {
        status: jest.fn().mockReturnThis(),
        json: jest.fn(),
      };
      const next = jest.fn();

      const middleware = auth.requireAuth(['admin', 'officer']);
      middleware(req, res, next);

      setImmediate(() => {
        expect(res.status).toHaveBeenCalledWith(403);
        expect(res.json).toHaveBeenCalledWith({
          error: {
            code: 'FORBIDDEN',
            message: 'Insufficient permissions',
          },
        });
        expect(next).not.toHaveBeenCalled();
        done();
      });
    });
  });

  describe('Missing Authorization header', () => {
    it('should return 401', () => {
      const req = {
        headers: {},
      };
      const res = {
        status: jest.fn().mockReturnThis(),
        json: jest.fn(),
      };
      const next = jest.fn();

      const middleware = auth.requireAuth();
      middleware(req, res, next);

      expect(res.status).toHaveBeenCalledWith(401);
      expect(res.json).toHaveBeenCalledWith({
        error: {
          code: 'MISSING_TOKEN',
          message: 'Authorization header is required',
        },
      });
      expect(next).not.toHaveBeenCalled();
    });
  });

  describe('HS256 token rejection', () => {
    it('should reject token signed with HS256', (done) => {
      const claims = {
        sub: 'user-123',
        role: 'admin',
        departmentId: 'dept-456',
      };
      // Sign with HS256 instead of RS256
      const token = jwt.sign(claims, 'secret', { algorithm: 'HS256', expiresIn: '1h' });

      const req = {
        headers: {
          authorization: `Bearer ${token}`,
        },
      };
      const res = {
        status: jest.fn().mockReturnThis(),
        json: jest.fn(),
      };
      const next = jest.fn();

      const middleware = auth.requireAuth(['admin']);
      middleware(req, res, next);

      setImmediate(() => {
        expect(res.status).toHaveBeenCalledWith(401);
        expect(res.json).toHaveBeenCalledWith({
          error: {
            code: 'INVALID_TOKEN',
            message: expect.any(String),
          },
        });
        expect(next).not.toHaveBeenCalled();
        done();
      });
    });
  });

  describe('alg: none rejection', () => {
    it('should reject token with alg: none', (done) => {
      // Create a token with alg: none (unsigned)
      const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
      const payload = Buffer.from(
        JSON.stringify({
          sub: 'user-123',
          role: 'admin',
          departmentId: 'dept-456',
        })
      ).toString('base64url');
      const token = `${header}.${payload}.`;

      const req = {
        headers: {
          authorization: `Bearer ${token}`,
        },
      };
      const res = {
        status: jest.fn().mockReturnThis(),
        json: jest.fn(),
      };
      const next = jest.fn();

      const middleware = auth.requireAuth(['admin']);
      middleware(req, res, next);

      setImmediate(() => {
        expect(res.status).toHaveBeenCalledWith(401);
        expect(res.json).toHaveBeenCalledWith({
          error: {
            code: 'INVALID_TOKEN',
            message: expect.any(String),
          },
        });
        expect(next).not.toHaveBeenCalled();
        done();
      });
    });
  });

  describe('Malformed Authorization header', () => {
    it('should return 401 for token without Bearer prefix', () => {
      const req = {
        headers: {
          authorization: 'some-token',
        },
      };
      const res = {
        status: jest.fn().mockReturnThis(),
        json: jest.fn(),
      };
      const next = jest.fn();

      const middleware = auth.requireAuth();
      middleware(req, res, next);

      expect(res.status).toHaveBeenCalledWith(401);
      expect(res.json).toHaveBeenCalledWith({
        error: {
          code: 'MALFORMED_TOKEN',
          message: 'Authorization header must be in format: Bearer <token>',
        },
      });
      expect(next).not.toHaveBeenCalled();
    });

    it('should return 401 for completely invalid token', (done) => {
      const req = {
        headers: {
          authorization: 'Bearer invalid.token.here',
        },
      };
      const res = {
        status: jest.fn().mockReturnThis(),
        json: jest.fn(),
      };
      const next = jest.fn();

      const middleware = auth.requireAuth();
      middleware(req, res, next);

      setImmediate(() => {
        expect(res.status).toHaveBeenCalledWith(401);
        expect(res.json).toHaveBeenCalledWith({
          error: {
            code: 'INVALID_TOKEN',
            message: expect.any(String),
          },
        });
        expect(next).not.toHaveBeenCalled();
        done();
      });
    });
  });

  describe('Multiple roles', () => {
    it('should pass when user has one of the allowed roles', (done) => {
      const claims = {
        sub: 'user-123',
        role: 'officer',
        departmentId: 'dept-456',
      };
      const token = testKeys.signToken(claims, { expiresIn: '1h' });

      const req = {
        headers: {
          authorization: `Bearer ${token}`,
        },
      };
      const res = {
        status: jest.fn().mockReturnThis(),
        json: jest.fn(),
      };
      const next = jest.fn();

      const middleware = auth.requireAuth(['admin', 'officer']);
      middleware(req, res, next);

      setImmediate(() => {
        expect(next).toHaveBeenCalledTimes(1);
        expect(req.user.role).toBe('officer');
        done();
      });
    });
  });
});
