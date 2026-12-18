'use strict';

const express = require('express');
const request = require('supertest');
const { requireJson } = require('../requireJson');
const { errorHandler } = require('../errorHandler');

function makeApp() {
  const app = express();
  app.use(requireJson());
  app.use(express.json());
  app.post('/test', (req, res) => res.json({ ok: true, body: req.body }));
  app.patch('/test', (req, res) => res.json({ ok: true, body: req.body }));
  app.use(errorHandler());
  return app;
}

describe('requireJson', () => {
  it('allows application/json bodies', async () => {
    const res = await request(makeApp()).post('/test').send({ a: 1 });
    expect(res.status).toBe(200);
    expect(res.body.body).toEqual({ a: 1 });
  });

  it('rejects a body with a non-JSON Content-Type with 400 MALFORMED_REQUEST', async () => {
    const res = await request(makeApp())
      .post('/test')
      .set('Content-Type', 'text/plain')
      .send('hello');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('MALFORMED_REQUEST');
  });

  it('rejects a PATCH body with a non-JSON Content-Type', async () => {
    const res = await request(makeApp())
      .patch('/test')
      .set('Content-Type', 'application/x-www-form-urlencoded')
      .send('a=1');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('MALFORMED_REQUEST');
  });

  it('lets GET requests without a body through', async () => {
    const app = express();
    app.use(requireJson());
    app.get('/test', (_req, res) => res.json({ ok: true }));
    const res = await request(app).get('/test');
    expect(res.status).toBe(200);
  });
});
