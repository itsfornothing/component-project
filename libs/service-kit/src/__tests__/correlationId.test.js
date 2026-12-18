'use strict';

const express = require('express');
const request = require('supertest');
const { correlationId } = require('../correlationId');

function makeApp() {
  const app = express();
  app.use(correlationId());
  app.get('/echo', (req, res) => {
    res.json({ correlationId: req.correlationId });
  });
  return app;
}

describe('correlationId middleware', () => {
  it('echoes a supplied X-Correlation-ID back in the response header', async () => {
    const app = makeApp();
    const id = 'test-correlation-id-123';
    const res = await request(app).get('/echo').set('X-Correlation-ID', id);

    expect(res.status).toBe(200);
    expect(res.headers['x-correlation-id']).toBe(id);
    expect(res.body.correlationId).toBe(id);
  });

  it('generates a new UUID when no X-Correlation-ID header is supplied', async () => {
    const app = makeApp();
    const res = await request(app).get('/echo');

    expect(res.status).toBe(200);
    const id = res.headers['x-correlation-id'];
    expect(id).toBeTruthy();
    // UUID v4 pattern
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
    expect(res.body.correlationId).toBe(id);
  });

  it('generates a different UUID for each request without an ID', async () => {
    const app = makeApp();
    const [r1, r2] = await Promise.all([request(app).get('/echo'), request(app).get('/echo')]);
    const id1 = r1.headers['x-correlation-id'];
    const id2 = r2.headers['x-correlation-id'];
    expect(id1).not.toBe(id2);
  });

  it('sets req.correlationId accessible to route handlers', async () => {
    const app = makeApp();
    const supplied = 'my-request-id';
    const res = await request(app).get('/echo').set('X-Correlation-ID', supplied);
    expect(res.body.correlationId).toBe(supplied);
  });
});
