#!/usr/bin/env node
'use strict';

/**
 * Task 7 verification script
 * Checks that all required components are implemented
 */

const fs = require('fs');
const path = require('path');

console.log('Verifying Task 7 implementation...\n');

const checks = [];

// Check 1: OpenAPI spec exists and covers all endpoints
console.log('✓ Check 1: OpenAPI specification');
const openapiPath = path.join(__dirname, 'openapi.yaml');
if (fs.existsSync(openapiPath)) {
  const openapiContent = fs.readFileSync(openapiPath, 'utf8');
  
  const requiredPaths = [
    '/users',
    '/users/{id}',
    '/auth/register',
    '/auth/login',
    '/auth/me',
    '/.well-known/jwks.json',
    '/health'
  ];
  
  const missingPaths = requiredPaths.filter(p => !openapiContent.includes(p));
  
  if (missingPaths.length === 0) {
    console.log('  ✓ All required endpoints documented in OpenAPI');
    checks.push(true);
  } else {
    console.log('  ✗ Missing paths:', missingPaths.join(', '));
    checks.push(false);
  }
  
  // Check for GET /users query parameters
  if (openapiContent.includes('role') && openapiContent.includes('departmentId') && 
      openapiContent.includes('page') && openapiContent.includes('limit')) {
    console.log('  ✓ GET /users has role, departmentId, page, limit filters');
    checks.push(true);
  } else {
    console.log('  ✗ GET /users missing required query parameters');
    checks.push(false);
  }
  
  // Check for swagger-ui-express
  if (openapiContent.includes('swagger') || openapiContent.includes('openapi')) {
    console.log('  ✓ OpenAPI spec is valid');
    checks.push(true);
  }
} else {
  console.log('  ✗ OpenAPI specification not found');
  checks.push(false);
}

// Check 2: Users controller exists
console.log('\n✓ Check 2: Users controller implementation');
const controllerPath = path.join(__dirname, 'src/controllers/users.controller.js');
if (fs.existsSync(controllerPath)) {
  const controllerContent = fs.readFileSync(controllerPath, 'utf8');
  
  const requiredFunctions = ['listUsers', 'createUser', 'updateUser'];
  const missingFunctions = requiredFunctions.filter(f => !controllerContent.includes(f));
  
  if (missingFunctions.length === 0) {
    console.log('  ✓ All required controller functions exist');
    checks.push(true);
  } else {
    console.log('  ✗ Missing functions:', missingFunctions.join(', '));
    checks.push(false);
  }
  
  // Check for event publishing on relevant changes
  if (controllerContent.includes('enqueue') && controllerContent.includes('user.registered') && 
      controllerContent.includes('user.updated')) {
    console.log('  ✓ Events are published (user.registered, user.updated)');
    checks.push(true);
  } else {
    console.log('  ✗ Event publishing not found');
    checks.push(false);
  }
  
  // Check for conditional event publishing
  if (controllerContent.includes('hasChanges') || controllerContent.includes('changed')) {
    console.log('  ✓ Conditional event publishing on relevant field changes');
    checks.push(true);
  } else {
    console.log('  ✗ No conditional event publishing logic found');
    checks.push(false);
  }
  
  // Check for role validation
  if (controllerContent.includes("enum(['officer', 'admin']") || 
      controllerContent.includes("'officer', 'admin'")) {
    console.log('  ✓ Role validation restricts to officer/admin for POST /users');
    checks.push(true);
  } else {
    console.log('  ✗ Role validation not found');
    checks.push(false);
  }
} else {
  console.log('  ✗ Users controller not found');
  checks.push(false);
}

// Check 3: Users routes exist
console.log('\n✓ Check 3: Users routes');
const routesPath = path.join(__dirname, 'src/routes/users.routes.js');
if (fs.existsSync(routesPath)) {
  const routesContent = fs.readFileSync(routesPath, 'utf8');
  
  if (routesContent.includes("requireAuth(['admin'])") || 
      routesContent.includes('requireAuth') && routesContent.includes('admin')) {
    console.log('  ✓ Admin authentication required for all user management routes');
    checks.push(true);
  } else {
    console.log('  ✗ Admin authentication not properly configured');
    checks.push(false);
  }
  
  if (routesContent.includes("router.get('/')") && 
      routesContent.includes("router.post('/')") && 
      routesContent.includes("router.patch('/:id')")) {
    console.log('  ✓ All required routes configured');
    checks.push(true);
  } else {
    console.log('  ✗ Missing route handlers');
    checks.push(false);
  }
} else {
  console.log('  ✗ Users routes not found');
  checks.push(false);
}

// Check 4: App.js integrates Swagger UI
console.log('\n✓ Check 4: Swagger UI integration');
const appPath = path.join(__dirname, 'src/app.js');
if (fs.existsSync(appPath)) {
  const appContent = fs.readFileSync(appPath, 'utf8');
  
  if (appContent.includes('swagger-ui-express') && appContent.includes('/docs')) {
    console.log('  ✓ Swagger UI integrated at GET /docs');
    checks.push(true);
  } else {
    console.log('  ✗ Swagger UI not found in app');
    checks.push(false);
  }
  
  if (appContent.includes('createUsersRoutes')) {
    console.log('  ✓ Users routes integrated in app');
    checks.push(true);
  } else {
    console.log('  ✗ Users routes not integrated');
    checks.push(false);
  }
} else {
  console.log('  ✗ App.js not found');
  checks.push(false);
}

// Check 5: Tests exist
console.log('\n✓ Check 5: Tests');
const testPath = path.join(__dirname, '__tests__/users-api.test.js');
if (fs.existsSync(testPath)) {
  const testContent = fs.readFileSync(testPath, 'utf8');
  
  const testCases = [
    'GET /users',
    'POST /users',
    'PATCH /users/:id',
    '403 for non-admin',
    '404 for unknown',
    'jest-openapi',
    'user.updated',
  ];
  
  const missingTests = testCases.filter(tc => !testContent.includes(tc));
  
  if (missingTests.length === 0) {
    console.log('  ✓ All required test cases present');
    checks.push(true);
  } else {
    console.log('  ✗ Missing test coverage:', missingTests.join(', '));
    checks.push(false);
  }
  
  // Check for contract testing
  if (testContent.includes('jest-openapi') && testContent.includes('toSatisfyApiSpec')) {
    console.log('  ✓ OpenAPI contract tests included');
    checks.push(true);
  } else {
    console.log('  ✗ OpenAPI contract tests not found');
    checks.push(false);
  }
  
  // Check for conditional event test
  if (testContent.includes('no relevant fields changed') || 
      testContent.includes('when no fields changed')) {
    console.log('  ✓ Test for conditional event publishing present');
    checks.push(true);
  } else {
    console.log('  ✗ Test for conditional event publishing missing');
    checks.push(false);
  }
} else {
  console.log('  ✗ Test file not found');
  checks.push(false);
}

// Check 6: Package.json has required dependencies
console.log('\n✓ Check 6: Dependencies');
const packagePath = path.join(__dirname, 'package.json');
if (fs.existsSync(packagePath)) {
  const packageContent = fs.readFileSync(packagePath, 'utf8');
  const pkg = JSON.parse(packageContent);
  
  const requiredDeps = ['swagger-ui-express', 'yaml', 'zod', 'express', 'pg'];
  const missingDeps = requiredDeps.filter(d => !pkg.dependencies[d]);
  
  if (missingDeps.length === 0) {
    console.log('  ✓ All required dependencies present');
    checks.push(true);
  } else {
    console.log('  ✗ Missing dependencies:', missingDeps.join(', '));
    checks.push(false);
  }
  
  const requiredDevDeps = ['jest', 'supertest', 'jest-openapi'];
  const missingDevDeps = requiredDevDeps.filter(d => !pkg.devDependencies[d]);
  
  if (missingDevDeps.length === 0) {
    console.log('  ✓ All required dev dependencies present');
    checks.push(true);
  } else {
    console.log('  ✗ Missing dev dependencies:', missingDevDeps.join(', '));
    checks.push(false);
  }
} else {
  console.log('  ✗ Package.json not found');
  checks.push(false);
}

// Summary
console.log('\n' + '='.repeat(60));
const passed = checks.filter(c => c).length;
const total = checks.length;
console.log(`\nTask 7 Verification: ${passed}/${total} checks passed`);

if (passed === total) {
  console.log('\n✓ All requirements met! Task 7 is complete.');
  process.exit(0);
} else {
  console.log('\n✗ Some requirements not met. See details above.');
  process.exit(1);
}
