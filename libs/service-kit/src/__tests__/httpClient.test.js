'use strict';

const http = require('http');
const { asyncLocalStorage } = require('../correlationStore');
const { httpClient, setAuthorization } = require('../httpClient');

/** Minimal HTTP server that records received headers and responds with 200 JSON. */
function makeServer() {
  let lastHeaders = {};
  const server = http.createServer((req, res) => {
    lastHeaders = req.headers;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true }));
  });
  return {
    start: () =>
      new Promise((resolve) => {
        server.listen(0, '127.0.0.1', () => resolve(server.address().port));
      }),
    stop: () => new Promise((resolve) => server.close(resolve)),
    getLastHeaders: () => lastHeaders,
  };
}

describe('httpClient', () => {
  let srv;
  let port;

  beforeAll(async () => {
    srv = makeServer();
    port = await srv.start();
  });

  afterAll(async () => {
    await srv.stop();
  });

  it('forwards X-Correlation-ID from AsyncLocalStorage context', async () => {
    const client = httpClient({ baseURL: `http://127.0.0.1:${port}`, timeoutMs: 2000 });

    await asyncLocalStorage.run({ correlationId: 'test-cid-999' }, async () => {
      await client.get('/');
    });

    expect(srv.getLastHeaders()['x-correlation-id']).toBe('test-cid-999');
  });

  it('does not set X-Correlation-ID when no ALS context is active', async () => {
    const client = httpClient({ baseURL: `http://127.0.0.1:${port}`, timeoutMs: 2000 });
    // Deliberately outside any ALS run() call
    await client.get('/');
    expect(srv.getLastHeaders()['x-correlation-id']).toBeUndefined();
  });

  it('forwards Authorization header from ALS context when set via setAuthorization', async () => {
    const client = httpClient({ baseURL: `http://127.0.0.1:${port}`, timeoutMs: 2000 });

    await asyncLocalStorage.run({ correlationId: 'cid-auth' }, async () => {
      setAuthorization('Bearer my-token-xyz');
      await client.get('/');
    });

    expect(srv.getLastHeaders()['authorization']).toBe('Bearer my-token-xyz');
  });

  it('uses the provided baseURL', async () => {
    const client = httpClient({ baseURL: `http://127.0.0.1:${port}`, timeoutMs: 2000 });
    const res = await client.get('/');
    expect(res.data).toEqual({ ok: true });
  });

  it('times out when timeoutMs is exceeded', async () => {
    const slowServer = http.createServer((_req, _res) => {
      // Never respond — simulates a timeout
    });
    const slowPort = await new Promise((resolve) => {
      slowServer.listen(0, '127.0.0.1', () => resolve(slowServer.address().port));
    });

    const client = httpClient({ baseURL: `http://127.0.0.1:${slowPort}`, timeoutMs: 50 });
    await expect(client.get('/')).rejects.toThrow();

    await new Promise((resolve) => slowServer.close(resolve));
  });
});
