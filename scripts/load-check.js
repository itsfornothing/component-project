'use strict';

const axios = require('axios');

const BASE_URL = (process.env.API_BASE_URL || 'http://api-gateway').replace(/\/$/, '');
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'admin@civiclink.local';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'Admin1234!';

const REQUESTS_PER_ENDPOINT = 200;
const CONCURRENCY = 20;
const P95_LIMIT_MS = 500;

const ENDPOINTS = ['/api/reports?page=1&limit=20', '/api/analytics/reports?page=1&limit=20'];

function percentile(values, p) {
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, index)];
}

async function runEndpoint(client, endpoint, total, concurrency) {
  const durations = [];
  const failures = [];
  let next = 0;

  async function worker() {
    for (;;) {
      const i = next;
      next += 1;
      if (i >= total) return;
      const started = process.hrtime.bigint();
      try {
        const res = await client.get(endpoint);
        const elapsedMs = Number(process.hrtime.bigint() - started) / 1e6;
        if (res.status >= 400) {
          failures.push(`HTTP ${res.status}`);
        } else {
          durations.push(elapsedMs);
        }
      } catch (err) {
        failures.push(err.response ? `HTTP ${err.response.status}` : err.message);
      }
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  return { durations, failures };
}

async function main() {
  const anon = axios.create({ baseURL: BASE_URL, timeout: 30000 });

  const loginRes = await anon.post('/api/auth/login', {
    email: ADMIN_EMAIL,
    password: ADMIN_PASSWORD,
  });
  const token = loginRes.data && loginRes.data.token;
  if (!token) {
    throw new Error('Login did not return a token');
  }

  const client = axios.create({
    baseURL: BASE_URL,
    timeout: 30000,
    headers: { Authorization: `Bearer ${token}` },
    validateStatus: () => true,
  });

  let failed = false;

  for (const endpoint of ENDPOINTS) {
    const { durations, failures } = await runEndpoint(
      client,
      endpoint,
      REQUESTS_PER_ENDPOINT,
      CONCURRENCY
    );

    if (failures.length > 0 || durations.length === 0) {
      console.error(
        `${endpoint}: ${failures.length} failed requests` +
          (failures.length ? ` (first: ${failures[0]})` : '')
      );
      failed = true;
      continue;
    }

    const p50 = percentile(durations, 50);
    const p95 = percentile(durations, 95);
    const p99 = percentile(durations, 99);
    console.log(
      `${endpoint}: n=${durations.length} p50=${p50.toFixed(1)}ms p95=${p95.toFixed(
        1
      )}ms p99=${p99.toFixed(1)}ms (limit ${P95_LIMIT_MS}ms)`
    );

    if (p95 > P95_LIMIT_MS) {
      console.error(`${endpoint}: p95 ${p95.toFixed(1)}ms exceeds ${P95_LIMIT_MS}ms`);
      failed = true;
    }
  }

  if (failed) {
    process.exit(1);
  }
  console.log('Load check passed: both endpoints p95 <= 500 ms');
}

main().catch((err) => {
  console.error('Load check failed:', err.message);
  process.exit(1);
});
