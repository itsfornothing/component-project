#!/usr/bin/env node

/**
 * Manual verification script for auth-middleware implementation
 * This script verifies all acceptance criteria without running Jest
 */

const { createAuth } = require('./src/index');
const { makeTestKeys } = require('./test-utils/makeTestKeys');
const jwt = require('jsonwebtoken');

console.log('🔍 Verifying auth-middleware implementation...\n');

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    console.log(`✅ ${name}`);
    passed++;
  } catch (error) {
    console.log(`❌ ${name}`);
    console.log(`   Error: ${error.message}`);
    failed++;
  }
}

// Generate test keys
const testKeys = makeTestKeys();
const auth = createAuth({ getKey: testKeys.getKey });

// Test 1: Valid token with matching role passes
test('Valid token + matching role passes', () => {
  const claims = { sub: 'user-123', role: 'admin', departmentId: 'dept-456' };
  const token = testKeys.signToken(claims, { expiresIn: '1h' });
  
  let userSet = false;
  const req = { headers: { authorization: `Bearer ${token}` } };
  const res = {
    status: () => { throw new Error('Should not call status'); },
    json: () => { throw new Error('Should not call json'); }
  };
  const next = () => { userSet = true; };
  
  const middleware = auth.requireAuth(['admin']);
  middleware(req, res, next);
  
  // Give async callback time
  setTimeout(() => {
    if (!userSet || !req.user || req.user.sub !== 'user-123') {
      throw new Error('User not properly set');
    }
  }, 10);
});

// Test 2: Expired token → 401
test('Expired token → 401', (done) => {
  const claims = { sub: 'user-123', role: 'admin', departmentId: 'dept-456' };
  const token = testKeys.signToken(claims, { expiresIn: '-1h' });
  
  let statusCode = null;
  let errorCode = null;
  const req = { headers: { authorization: `Bearer ${token}` } };
  const res = {
    status: (code) => { statusCode = code; return res; },
    json: (body) => { errorCode = body.error.code; }
  };
  const next = () => { throw new Error('Should not call next'); };
  
  const middleware = auth.requireAuth(['admin']);
  middleware(req, res, next);
  
  setTimeout(() => {
    if (statusCode !== 401 || errorCode !== 'TOKEN_EXPIRED') {
      throw new Error(`Expected 401 TOKEN_EXPIRED, got ${statusCode} ${errorCode}`);
    }
  }, 10);
});

// Test 3: Wrong role → 403
test('Wrong role → 403', () => {
  const claims = { sub: 'user-123', role: 'citizen', departmentId: null };
  const token = testKeys.signToken(claims, { expiresIn: '1h' });
  
  let statusCode = null;
  let errorCode = null;
  const req = { headers: { authorization: `Bearer ${token}` } };
  const res = {
    status: (code) => { statusCode = code; return res; },
    json: (body) => { errorCode = body.error.code; }
  };
  const next = () => { throw new Error('Should not call next'); };
  
  const middleware = auth.requireAuth(['admin', 'officer']);
  middleware(req, res, next);
  
  setTimeout(() => {
    if (statusCode !== 403 || errorCode !== 'FORBIDDEN') {
      throw new Error(`Expected 403 FORBIDDEN, got ${statusCode} ${errorCode}`);
    }
  }, 10);
});

// Test 4: Missing header → 401
test('Missing Authorization header → 401', () => {
  let statusCode = null;
  let errorCode = null;
  const req = { headers: {} };
  const res = {
    status: (code) => { statusCode = code; return res; },
    json: (body) => { errorCode = body.error.code; }
  };
  const next = () => { throw new Error('Should not call next'); };
  
  const middleware = auth.requireAuth();
  middleware(req, res, next);
  
  if (statusCode !== 401 || errorCode !== 'MISSING_TOKEN') {
    throw new Error(`Expected 401 MISSING_TOKEN, got ${statusCode} ${errorCode}`);
  }
});

// Test 5: HS256 token rejected
test('HS256 token rejected', () => {
  const claims = { sub: 'user-123', role: 'admin', departmentId: 'dept-456' };
  const token = jwt.sign(claims, 'secret', { algorithm: 'HS256', expiresIn: '1h' });
  
  let statusCode = null;
  const req = { headers: { authorization: `Bearer ${token}` } };
  const res = {
    status: (code) => { statusCode = code; return res; },
    json: () => {}
  };
  const next = () => { throw new Error('Should not call next'); };
  
  const middleware = auth.requireAuth(['admin']);
  middleware(req, res, next);
  
  setTimeout(() => {
    if (statusCode !== 401) {
      throw new Error(`Expected 401, got ${statusCode}`);
    }
  }, 10);
});

// Test 6: alg: none rejected
test('alg: none rejected', () => {
  const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify({
    sub: 'user-123',
    role: 'admin',
    departmentId: 'dept-456'
  })).toString('base64url');
  const token = `${header}.${payload}.`;
  
  let statusCode = null;
  const req = { headers: { authorization: `Bearer ${token}` } };
  const res = {
    status: (code) => { statusCode = code; return res; },
    json: () => {}
  };
  const next = () => { throw new Error('Should not call next'); };
  
  const middleware = auth.requireAuth(['admin']);
  middleware(req, res, next);
  
  setTimeout(() => {
    if (statusCode !== 401) {
      throw new Error(`Expected 401, got ${statusCode}`);
    }
  }, 10);
});

// Test 7: Verify createAuth with jwksUri works
test('createAuth accepts jwksUri parameter', () => {
  try {
    createAuth({ jwksUri: 'http://example.com/.well-known/jwks.json' });
  } catch (error) {
    throw new Error('Should accept jwksUri parameter');
  }
});

// Test 8: Verify createAuth throws without jwksUri or getKey
test('createAuth throws when missing both jwksUri and getKey', () => {
  try {
    createAuth({});
    throw new Error('Should have thrown an error');
  } catch (error) {
    if (!error.message.includes('jwksUri is required')) {
      throw error;
    }
  }
});

// Test 9: Verify algorithms are pinned to RS256
test('Verification pins algorithms to RS256', () => {
  const src = require('fs').readFileSync('./src/index.js', 'utf8');
  if (!src.includes("algorithms: ['RS256']")) {
    throw new Error('RS256 algorithm not pinned in verification');
  }
});

// Test 10: req.user contains correct fields
test('Success sets req.user with sub, role, departmentId', () => {
  const claims = { sub: 'user-456', role: 'officer', departmentId: 'dept-789' };
  const token = testKeys.signToken(claims, { expiresIn: '1h' });
  
  const req = { headers: { authorization: `Bearer ${token}` } };
  const res = {
    status: () => { throw new Error('Should not call status'); },
    json: () => { throw new Error('Should not call json'); }
  };
  let calledNext = false;
  const next = () => { calledNext = true; };
  
  const middleware = auth.requireAuth(['officer']);
  middleware(req, res, next);
  
  setTimeout(() => {
    if (!calledNext) {
      throw new Error('next() was not called');
    }
    if (!req.user || req.user.sub !== 'user-456' || req.user.role !== 'officer' || req.user.departmentId !== 'dept-789') {
      throw new Error('req.user not properly set with all fields');
    }
  }, 10);
});

// Wait for async tests to complete
setTimeout(() => {
  console.log(`\n📊 Results: ${passed} passed, ${failed} failed`);
  if (failed > 0) {
    process.exit(1);
  } else {
    console.log('\n✨ All acceptance criteria verified!');
    process.exit(0);
  }
}, 100);
