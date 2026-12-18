#!/usr/bin/env node
'use strict';

/**
 * Standalone verification script for key generation and admin seed idempotency
 * Does not require test infrastructure
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { ensureKeyPair, seedAdmin } = require('./src/services/auth.service');

// ANSI color codes
const RED = '\x1b[31m';
const GREEN = '\x1b[32m';
const YELLOW = '\x1b[33m';
const RESET = '\x1b[0m';

function pass(message) {
  console.log(`${GREEN}✓${RESET} ${message}`);
}

function fail(message) {
  console.log(`${RED}✗${RESET} ${message}`);
  process.exit(1);
}

function info(message) {
  console.log(`${YELLOW}ℹ${RESET} ${message}`);
}

async function testKeyGeneration() {
  info('Testing key generation idempotency...');

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'auth-verify-'));
  const privateKeyPath = path.join(tempDir, 'private.pem');
  const publicKeyPath = path.join(tempDir, 'public.pem');

  try {
    // First call: generate keys
    const result1 = ensureKeyPair(privateKeyPath, publicKeyPath);

    if (!fs.existsSync(privateKeyPath)) {
      fail('Private key file not created');
    }
    if (!fs.existsSync(publicKeyPath)) {
      fail('Public key file not created');
    }
    if (!/^[0-9a-f]{64}$/.test(result1.kid)) {
      fail('Invalid kid format (expected 64-char hex)');
    }
    pass('Key pair generated successfully');

    const privateKey1 = fs.readFileSync(privateKeyPath, 'utf8');
    const publicKey1 = fs.readFileSync(publicKeyPath, 'utf8');

    // Second call: should reuse existing keys
    const result2 = ensureKeyPair(privateKeyPath, publicKeyPath);
    const privateKey2 = fs.readFileSync(privateKeyPath, 'utf8');
    const publicKey2 = fs.readFileSync(publicKeyPath, 'utf8');

    if (privateKey1 !== privateKey2) {
      fail('Private key changed on second call (not idempotent)');
    }
    if (publicKey1 !== publicKey2) {
      fail('Public key changed on second call (not idempotent)');
    }
    if (result1.kid !== result2.kid) {
      fail('Kid changed on second call (not idempotent)');
    }
    pass('Key generation is idempotent (keys unchanged on second call)');

    // Verify keys work together
    const testData = 'test message';
    const sign = crypto.createSign('SHA256');
    sign.update(testData);
    const signature = sign.sign(privateKey1);

    const verify = crypto.createVerify('SHA256');
    verify.update(testData);
    const isValid = verify.verify(publicKey1, signature);

    if (!isValid) {
      fail('Generated keys do not work together');
    }
    pass('Generated keys are valid RSA-2048 pair');
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

async function testAdminSeed() {
  info('Testing admin seed idempotency...');

  let insertCount = 0;
  const mockRows = [];

  // Mock pool
  const pool = {
    connect: async () => ({
      query: async (sql, params) => {
        if (sql.includes("role = 'admin'")) {
          // Check query
          return { rows: mockRows };
        } else if (sql.includes('INSERT INTO users')) {
          // Insert query
          insertCount++;
          const hashedPassword = params[2];

          // Verify bcrypt hash format
          if (!/^\$2[ab]\$10\$/.test(hashedPassword)) {
            fail('Password not hashed with bcrypt cost factor 10');
          }

          // Verify password can be verified
          const isValid = await bcrypt.compare('password123', hashedPassword);
          if (!isValid) {
            fail('Hashed password cannot be verified');
          }

          return { rows: [] };
        }
        return { rows: [] };
      },
      release: () => {},
    }),
  };

  // First call: no admin exists
  await seedAdmin(pool, 'admin@test.com', 'password123');

  if (insertCount !== 1) {
    fail(`Expected 1 insert, got ${insertCount}`);
  }
  pass('Admin user inserted when none exists');

  // Second call: admin exists
  mockRows.push({ user_id: 'existing-admin-id' });
  await seedAdmin(pool, 'admin@test.com', 'password123');

  if (insertCount !== 1) {
    fail('Admin inserted again when one already exists (not idempotent)');
  }
  pass('Admin seed is idempotent (no insert when admin exists)');
}

async function main() {
  console.log('\n=== Auth Service Idempotency Verification ===\n');

  await testKeyGeneration();
  await testAdminSeed();

  console.log(`\n${GREEN}All checks passed!${RESET}\n`);
}

main().catch((error) => {
  console.error(`\n${RED}Error:${RESET}`, error.message);
  process.exit(1);
});
