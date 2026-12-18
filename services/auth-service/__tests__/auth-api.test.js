'use strict';

const request = require('supertest');
const jwt = require('jsonwebtoken');
const { startPostgres } = require('@civic-link/service-kit/test-utils');
const { createAuth } = require('@civic-link/auth-middleware');
const { makeTestKeys } = require('@civic-link/auth-middleware/test-utils');
const { createApp } = require('../src/app');
const { runMigrations } = require('@civic-link/service-kit');
const path = require('path');

describe('Auth API Integration Tests', () => {
  let pgContainer;
  let pool;
  let app;
  let testKeys;
  let realKeys;

  beforeAll(async () => {
    // Start test Postgres
    pgContainer = await startPostgres({ postgis: false });
    pool = pgContainer.pool;

    // Run migrations
    const migrationsDir = path.join(__dirname, '../src/migrations');
    await runMigrations(pool, migrationsDir);

    // Generate test keys for auth middleware (for /me endpoint)
    testKeys = makeTestKeys();
    const auth = createAuth({ getKey: testKeys.getKey });

    // Generate separate real keys for the service to sign tokens
    // We need actual PEM strings for the token service
    const crypto = require('crypto');
    const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
      modulusLength: 2048,
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    });

    realKeys = {
      privateKey,
      publicKey,
      kid: 'test-kid',
    };

    // Create app
    app = createApp({
      pool,
      auth,
      config: {},
      keys: realKeys,
    });
  }, 60000);

  afterAll(async () => {
    if (pgContainer) await pgContainer.stop();
  });

  describe('POST /auth/register', () => {
    it('should register a new citizen and return 201', async () => {
      const response = await request(app)
        .post('/auth/register')
        .send({
          fullName: 'John Doe',
          email: 'john@example.com',
          password: 'password123',
        })
        .expect(201);

      expect(response.body).toMatchObject({
        email: 'john@example.com',
        full_name: 'John Doe',
        role: 'citizen',
        is_active: true,
      });
      expect(response.body.user_id).toBeDefined();
      expect(response.body.password_hash).toBeUndefined();
    });

    it('should ignore role field and force citizen role', async () => {
      const response = await request(app)
        .post('/auth/register')
        .send({
          fullName: 'Jane Admin',
          email: 'jane@example.com',
          password: 'password123',
          role: 'admin', // Should be ignored
        })
        .expect(201);

      expect(response.body.role).toBe('citizen');
    });

    it('should return 409 when email already exists', async () => {
      // Register first user
      await request(app)
        .post('/auth/register')
        .send({
          fullName: 'Alice',
          email: 'alice@example.com',
          password: 'password123',
        })
        .expect(201);

      // Try to register with same email
      const response = await request(app)
        .post('/auth/register')
        .send({
          fullName: 'Alice Again',
          email: 'alice@example.com',
          password: 'different',
        })
        .expect(409);

      expect(response.body.error.code).toBe('EMAIL_CONFLICT');
    });

    it('should return 422 when password is too short', async () => {
      const response = await request(app)
        .post('/auth/register')
        .send({
          fullName: 'Bob',
          email: 'bob@example.com',
          password: 'short',
        })
        .expect(422);

      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('should return 422 when password is too long (73 chars)', async () => {
      const longPassword = 'a'.repeat(73);
      const response = await request(app)
        .post('/auth/register')
        .send({
          fullName: 'Bob Long',
          email: 'bob.long@example.com',
          password: longPassword,
        })
        .expect(422);

      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('should accept password with exactly 72 chars', async () => {
      const maxPassword = 'a'.repeat(72);
      const response = await request(app)
        .post('/auth/register')
        .send({
          fullName: 'Bob Max',
          email: 'bob.max@example.com',
          password: maxPassword,
        })
        .expect(201);

      expect(response.body.role).toBe('citizen');
    });

    it('should return 400 when body is malformed JSON', async () => {
      const response = await request(app)
        .post('/auth/register')
        .set('Content-Type', 'application/json')
        .send('{ invalid json')
        .expect(400);

      expect(response.body.error.code).toBe('MALFORMED_REQUEST');
    });

    it('should return 400 when Content-Type is not application/json', async () => {
      const response = await request(app)
        .post('/auth/register')
        .set('Content-Type', 'text/plain')
        .send('not json')
        .expect(400);

      expect(response.body.error.code).toBe('MALFORMED_REQUEST');
    });

    it('should return 422 when required fields are missing', async () => {
      const response = await request(app)
        .post('/auth/register')
        .send({
          email: 'missing@example.com',
          // fullName and password missing
        })
        .expect(422);

      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('should create an outbox row after registration', async () => {
      await request(app)
        .post('/auth/register')
        .send({
          fullName: 'Outbox Test',
          email: 'outbox@example.com',
          password: 'password123',
        })
        .expect(201);

      // Check outbox
      const { rows } = await pool.query(
        `SELECT * FROM outbox WHERE routing_key = 'user.registered' ORDER BY created_at DESC LIMIT 1`
      );

      expect(rows.length).toBe(1);
      expect(rows[0].routing_key).toBe('user.registered');
      const payload = rows[0].payload;
      expect(payload.eventType).toBe('user.registered');
      expect(payload.data.email).toBe('outbox@example.com');
    });
  });

  describe('POST /auth/login', () => {
    beforeAll(async () => {
      // Create a test user
      await request(app).post('/auth/register').send({
        fullName: 'Login Test User',
        email: 'login@example.com',
        password: 'password123',
      });
    });

    it('should login with valid credentials and return token', async () => {
      const response = await request(app)
        .post('/auth/login')
        .send({
          email: 'login@example.com',
          password: 'password123',
        })
        .expect(200);

      expect(response.body.token).toBeDefined();
      expect(response.body.user).toMatchObject({
        email: 'login@example.com',
        role: 'citizen',
      });
      expect(response.body.user.password_hash).toBeUndefined();

      // Verify token structure
      const decoded = jwt.decode(response.body.token);
      expect(decoded.sub).toBeDefined();
      expect(decoded.role).toBe('citizen');
      expect(decoded.exp).toBeDefined();
    });

    it('should return 401 with wrong password', async () => {
      const response = await request(app)
        .post('/auth/login')
        .send({
          email: 'login@example.com',
          password: 'wrongpassword',
        })
        .expect(401);

      expect(response.body.error.code).toBe('INVALID_CREDENTIALS');
    });

    it('should return 401 with unknown email', async () => {
      const response = await request(app)
        .post('/auth/login')
        .send({
          email: 'unknown@example.com',
          password: 'password123',
        })
        .expect(401);

      expect(response.body.error.code).toBe('INVALID_CREDENTIALS');
    });

    it('should return 403 for inactive user', async () => {
      // Create and deactivate a user
      const registerResponse = await request(app).post('/auth/register').send({
        fullName: 'Inactive User',
        email: 'inactive@example.com',
        password: 'password123',
      });

      const userId = registerResponse.body.user_id;

      // Deactivate user directly in DB
      await pool.query(`UPDATE users SET is_active = FALSE WHERE user_id = $1`, [userId]);

      // Try to login
      const response = await request(app)
        .post('/auth/login')
        .send({
          email: 'inactive@example.com',
          password: 'password123',
        })
        .expect(403);

      expect(response.body.error.code).toBe('ACCOUNT_INACTIVE');
    });

    it('should verify token against JWKS', async () => {
      // Login to get a token
      const loginResponse = await request(app)
        .post('/auth/login')
        .send({
          email: 'login@example.com',
          password: 'password123',
        })
        .expect(200);

      const token = loginResponse.body.token;

      // Get JWKS
      const jwksResponse = await request(app).get('/.well-known/jwks.json').expect(200);

      expect(jwksResponse.body.keys).toBeDefined();
      expect(jwksResponse.body.keys.length).toBeGreaterThan(0);
      const jwk = jwksResponse.body.keys[0];

      // Verify token can be decoded (full verification would need jwks-rsa)
      const decoded = jwt.decode(token, { complete: true });
      expect(decoded.header.kid).toBeDefined();
      expect(decoded.header.alg).toBe('RS256');

      // Cryptographically verify the token signature using the served JWK
      const crypto = require('crypto');
      expect(jwk.kid).toBe(decoded.header.kid);
      const publicKey = crypto.createPublicKey({ key: jwk, format: 'jwk' });
      const verified = jwt.verify(token, publicKey, { algorithms: ['RS256'] });
      expect(verified.sub).toBeDefined();
      expect(verified.role).toBe('citizen');
    });
  });

  describe('GET /auth/me', () => {
    let token;
    let userId;

    beforeAll(async () => {
      // Create a user and get token
      const registerResponse = await request(app).post('/auth/register').send({
        fullName: 'Me Test User',
        email: 'me@example.com',
        password: 'password123',
      });

      userId = registerResponse.body.user_id;

      // Generate token using test keys
      token = testKeys.signToken({
        sub: userId,
        role: 'citizen',
        departmentId: null,
      });
    });

    it('should return current user profile with valid token', async () => {
      const response = await request(app)
        .get('/auth/me')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(response.body).toMatchObject({
        user_id: userId,
        email: 'me@example.com',
        full_name: 'Me Test User',
        role: 'citizen',
      });
      expect(response.body.password_hash).toBeUndefined();
    });

    it('should return 401 without token', async () => {
      const response = await request(app).get('/auth/me').expect(401);

      expect(response.body.error.code).toBe('MISSING_TOKEN');
    });

    it('should return 401 with invalid token', async () => {
      const response = await request(app)
        .get('/auth/me')
        .set('Authorization', 'Bearer invalid.token.here')
        .expect(401);

      expect(response.body.error.code).toBe('INVALID_TOKEN');
    });

    it('should return 401 with expired token', async () => {
      const expiredToken = testKeys.signToken(
        {
          sub: userId,
          role: 'citizen',
          departmentId: null,
        },
        { expiresIn: '-1h' }
      );

      const response = await request(app)
        .get('/auth/me')
        .set('Authorization', `Bearer ${expiredToken}`)
        .expect(401);

      expect(response.body.error.code).toBe('TOKEN_EXPIRED');
    });
  });

  describe('GET /.well-known/jwks.json', () => {
    it('should return JWKS without authentication', async () => {
      const response = await request(app).get('/.well-known/jwks.json').expect(200);

      expect(response.body.keys).toBeDefined();
      expect(response.body.keys.length).toBeGreaterThan(0);

      const key = response.body.keys[0];
      expect(key.kid).toBeDefined();
      expect(key.kty).toBe('RSA');
      expect(key.use).toBe('sig');
      expect(key.alg).toBe('RS256');
      expect(key.n).toBeDefined();
      expect(key.e).toBeDefined();
    });
  });
});
