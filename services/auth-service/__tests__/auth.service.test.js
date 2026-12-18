'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { generateKeyPair, ensureKeyPair, seedAdmin } = require('../src/services/auth.service');

describe('auth.service', () => {
  let tempDir;

  beforeEach(() => {
    // Create a temporary directory for each test
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'auth-test-'));
  });

  afterEach(() => {
    // Clean up temporary directory
    if (fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  describe('generateKeyPair', () => {
    it('should generate RSA key pair and write PEM files', () => {
      const privateKeyPath = path.join(tempDir, 'private.pem');
      const publicKeyPath = path.join(tempDir, 'public.pem');

      const { kid } = generateKeyPair(privateKeyPath, publicKeyPath);

      // Check files exist
      expect(fs.existsSync(privateKeyPath)).toBe(true);
      expect(fs.existsSync(publicKeyPath)).toBe(true);

      // Check kid is a 64-character hex string (SHA-256)
      expect(kid).toMatch(/^[0-9a-f]{64}$/);

      // Verify private key format
      const privateKey = fs.readFileSync(privateKeyPath, 'utf8');
      expect(privateKey).toContain('BEGIN PRIVATE KEY');
      expect(privateKey).toContain('END PRIVATE KEY');

      // Verify public key format
      const publicKey = fs.readFileSync(publicKeyPath, 'utf8');
      expect(publicKey).toContain('BEGIN PUBLIC KEY');
      expect(publicKey).toContain('END PUBLIC KEY');

      // Verify keys work together
      const testData = 'test message';
      const sign = crypto.createSign('SHA256');
      sign.update(testData);
      const signature = sign.sign(privateKey);

      const verify = crypto.createVerify('SHA256');
      verify.update(testData);
      const isValid = verify.verify(publicKey, signature);
      expect(isValid).toBe(true);
    });

    it('should create directory if it does not exist', () => {
      const nestedDir = path.join(tempDir, 'nested', 'path');
      const privateKeyPath = path.join(nestedDir, 'private.pem');
      const publicKeyPath = path.join(nestedDir, 'public.pem');

      generateKeyPair(privateKeyPath, publicKeyPath);

      expect(fs.existsSync(nestedDir)).toBe(true);
      expect(fs.existsSync(privateKeyPath)).toBe(true);
      expect(fs.existsSync(publicKeyPath)).toBe(true);
    });
  });

  describe('ensureKeyPair (idempotency test)', () => {
    it('should generate keys if they do not exist', () => {
      const privateKeyPath = path.join(tempDir, 'private.pem');
      const publicKeyPath = path.join(tempDir, 'public.pem');

      const result1 = ensureKeyPair(privateKeyPath, publicKeyPath);

      expect(fs.existsSync(privateKeyPath)).toBe(true);
      expect(fs.existsSync(publicKeyPath)).toBe(true);
      expect(result1.kid).toMatch(/^[0-9a-f]{64}$/);
    });

    it('should not regenerate keys if they already exist (idempotent)', () => {
      const privateKeyPath = path.join(tempDir, 'private.pem');
      const publicKeyPath = path.join(tempDir, 'public.pem');

      // First call: generate keys
      const result1 = ensureKeyPair(privateKeyPath, publicKeyPath);
      const privateKey1 = fs.readFileSync(privateKeyPath, 'utf8');
      const publicKey1 = fs.readFileSync(publicKeyPath, 'utf8');

      // Second call: should use existing keys
      const result2 = ensureKeyPair(privateKeyPath, publicKeyPath);
      const privateKey2 = fs.readFileSync(privateKeyPath, 'utf8');
      const publicKey2 = fs.readFileSync(publicKeyPath, 'utf8');

      // Keys should be identical
      expect(privateKey1).toBe(privateKey2);
      expect(publicKey1).toBe(publicKey2);
      expect(result1.kid).toBe(result2.kid);
    });

    it('should derive the same kid from existing public key', () => {
      const privateKeyPath = path.join(tempDir, 'private.pem');
      const publicKeyPath = path.join(tempDir, 'public.pem');

      // Generate keys
      const { kid: kid1 } = generateKeyPair(privateKeyPath, publicKeyPath);

      // Ensure should derive the same kid
      const { kid: kid2 } = ensureKeyPair(privateKeyPath, publicKeyPath);

      expect(kid1).toBe(kid2);
    });
  });

  describe('seedAdmin (idempotency test)', () => {
    let pool;
    let mockQuery;

    beforeEach(() => {
      mockQuery = jest.fn();
      pool = {
        connect: jest.fn().mockResolvedValue({
          query: mockQuery,
          release: jest.fn(),
        }),
      };
    });

    it('should insert admin user when none exists', async () => {
      // Mock: no admin exists
      mockQuery.mockResolvedValueOnce({ rows: [] });
      // Mock: insert succeeds
      mockQuery.mockResolvedValueOnce({ rows: [] });

      await seedAdmin(pool, 'admin@test.com', 'password123');

      expect(mockQuery).toHaveBeenCalledTimes(2);
      // First query: check for admin
      expect(mockQuery.mock.calls[0][0]).toContain("role = 'admin'");
      // Second query: insert admin
      expect(mockQuery.mock.calls[1][0]).toContain('INSERT INTO users');
      expect(mockQuery.mock.calls[1][1][0]).toBe('admin@test.com');

      // Verify password is hashed
      const hashedPassword = mockQuery.mock.calls[1][1][2];
      const isValidHash = await bcrypt.compare('password123', hashedPassword);
      expect(isValidHash).toBe(true);
    });

    it('should not insert admin when one already exists (idempotent)', async () => {
      // Mock: admin already exists
      mockQuery.mockResolvedValueOnce({
        rows: [{ user_id: 'existing-admin-id' }],
      });

      await seedAdmin(pool, 'admin@test.com', 'password123');

      // Only the check query should have been called
      expect(mockQuery).toHaveBeenCalledTimes(1);
      expect(mockQuery.mock.calls[0][0]).toContain("role = 'admin'");
    });

    it('should hash password with bcrypt cost factor 10', async () => {
      mockQuery.mockResolvedValueOnce({ rows: [] });
      mockQuery.mockResolvedValueOnce({ rows: [] });

      await seedAdmin(pool, 'admin@test.com', 'password123');

      const hashedPassword = mockQuery.mock.calls[1][1][2];

      // bcrypt hashes start with $2a$ or $2b$ followed by cost factor
      expect(hashedPassword).toMatch(/^\$2[ab]\$10\$/);
    });
  });
});
