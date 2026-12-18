'use strict';

const express = require('express');
const request = require('supertest');
const { z } = require('zod');
const { HttpError, errorHandler } = require('../errorHandler');
const { notFound } = require('../notFound');

/** Build a minimal Express app that throws the given error. */
function makeApp(thrower) {
  const app = express();
  app.use(express.json());
  app.get('/test', (_req, _res, next) => {
    try {
      thrower();
    } catch (err) {
      next(err);
    }
  });
  app.use(notFound());
  app.use(errorHandler());
  return app;
}

describe('errorHandler', () => {
  describe('ZodError → 422 VALIDATION_ERROR', () => {
    it('returns 422 when a zod schema parse fails', async () => {
      const app = makeApp(() => {
        z.object({ name: z.string() }).parse({ name: 42 });
      });
      const res = await request(app).get('/test');
      expect(res.status).toBe(422);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
      expect(res.body.error.message).toMatch(/name/i);
    });
  });

  describe('SyntaxError → 400 MALFORMED_REQUEST', () => {
    it('returns 400 when body-parser encounters invalid JSON', async () => {
      const app = express();
      app.use(express.json());
      app.post('/test', (_req, res) => res.json({ ok: true }));
      app.use(errorHandler());

      const res = await request(app)
        .post('/test')
        .set('Content-Type', 'application/json')
        .send('{ bad json }');

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('MALFORMED_REQUEST');
    });

    it('returns 400 when a SyntaxError with JSON in the message is thrown', async () => {
      const app = makeApp(() => {
        const err = new SyntaxError('Unexpected token in JSON');
        throw err;
      });
      const res = await request(app).get('/test');
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('MALFORMED_REQUEST');
    });
  });

  describe('HttpError → custom status and code', () => {
    it('returns 404 NOT_FOUND', async () => {
      const app = makeApp(() => {
        throw new HttpError(404, 'NOT_FOUND', 'Report not found');
      });
      const res = await request(app).get('/test');
      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('NOT_FOUND');
      expect(res.body.error.message).toBe('Report not found');
    });

    it('returns 409 with a custom code', async () => {
      const app = makeApp(() => {
        throw new HttpError(409, 'EMAIL_CONFLICT', 'Email already exists');
      });
      const res = await request(app).get('/test');
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('EMAIL_CONFLICT');
    });

    it('returns 403 FORBIDDEN', async () => {
      const app = makeApp(() => {
        throw new HttpError(403, 'FORBIDDEN', 'Access denied');
      });
      const res = await request(app).get('/test');
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    });
  });

  describe('unknown error → 500 INTERNAL_ERROR', () => {
    it('returns 500 for a plain Error', async () => {
      const app = makeApp(() => {
        throw new Error('Something went wrong');
      });
      const res = await request(app).get('/test');
      expect(res.status).toBe(500);
      expect(res.body.error.code).toBe('INTERNAL_ERROR');
    });
  });

  describe('error response shape', () => {
    it('always wraps under { error: { code, message } }', async () => {
      const app = makeApp(() => {
        throw new HttpError(422, 'SOME_CODE', 'msg');
      });
      const res = await request(app).get('/test');
      expect(res.body).toHaveProperty('error');
      expect(res.body.error).toHaveProperty('code');
      expect(res.body.error).toHaveProperty('message');
    });
  });
});

describe('notFound middleware', () => {
  it('returns 404 NOT_FOUND for an unmatched route', async () => {
    const app = express();
    app.use(notFound());
    const res = await request(app).get('/does-not-exist');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });
});

describe('HttpError class', () => {
  it('stores status, code, and message', () => {
    const err = new HttpError(401, 'UNAUTHORIZED', 'Token expired');
    expect(err.status).toBe(401);
    expect(err.code).toBe('UNAUTHORIZED');
    expect(err.message).toBe('Token expired');
    expect(err instanceof Error).toBe(true);
  });
});
