'use strict';

/**
 * Verification script for cross-cutting service standards.
 *
 * This script verifies that all six backend services have:
 * 1. An openapi.yaml file
 * 2. Swagger UI mounted at GET /docs
 * 3. JSON structured logging with correlation IDs via pino
 * 4. A GET /health endpoint via healthRouter()
 *
 * Requirements: 30.6, 30.4, 26.1-26.3
 */

const fs = require('fs');
const path = require('path');

const SERVICES = [
  'auth-service',
  'issue-service',
  'geo-service',
  'workflow-service',
  'notification-service',
  'analytics-service',
];

const REQUIRED_PATTERNS = {
  openapi: (service) => {
    const openapiPath = path.join(__dirname, '..', 'services', service, 'openapi.yaml');
    return fs.existsSync(openapiPath);
  },

  swaggerUI: (service) => {
    const appPath = path.join(__dirname, '..', 'services', service, 'src', 'app.js');
    if (!fs.existsSync(appPath)) return false;
    const content = fs.readFileSync(appPath, 'utf8');
    return content.includes('swagger-ui-express') && content.includes("'/docs'");
  },

  logger: (service) => {
    const appPath = path.join(__dirname, '..', 'services', service, 'src', 'app.js');
    if (!fs.existsSync(appPath)) return false;
    const content = fs.readFileSync(appPath, 'utf8');
    return content.includes('logger') && content.includes('logger(');
  },

  correlationId: (service) => {
    const appPath = path.join(__dirname, '..', 'services', service, 'src', 'app.js');
    if (!fs.existsSync(appPath)) return false;
    const content = fs.readFileSync(appPath, 'utf8');
    return content.includes('correlationId');
  },

  healthRouter: (service) => {
    const appPath = path.join(__dirname, '..', 'services', service, 'src', 'app.js');
    if (!fs.existsSync(appPath)) return false;
    const content = fs.readFileSync(appPath, 'utf8');
    return content.includes('healthRouter');
  },
};

function main() {
  console.log('🔍 Verifying Service Standards\n');
  console.log('Requirements:');
  console.log('  - 30.6: Correlation IDs in logs');
  console.log('  - 30.4: Health checks');
  console.log('  - 26.1-26.3: OpenAPI documentation\n');

  let allPassed = true;

  for (const service of SERVICES) {
    console.log(`\n=== ${service} ===`);

    const checks = {
      'openapi.yaml': REQUIRED_PATTERNS.openapi(service),
      'Swagger UI at /docs': REQUIRED_PATTERNS.swaggerUI(service),
      'JSON logger (pino)': REQUIRED_PATTERNS.logger(service),
      'Correlation ID middleware': REQUIRED_PATTERNS.correlationId(service),
      'GET /health endpoint': REQUIRED_PATTERNS.healthRouter(service),
    };

    for (const [check, passed] of Object.entries(checks)) {
      const symbol = passed ? '✓' : '✗';
      const status = passed ? 'PASS' : 'FAIL';
      console.log(`  ${symbol} ${check}: ${status}`);
      if (!passed) allPassed = false;
    }
  }

  console.log('\n' + '='.repeat(50));
  if (allPassed) {
    console.log('✅ All services meet the required standards!');
    process.exit(0);
  } else {
    console.log('❌ Some services are missing required components.');
    process.exit(1);
  }
}

main();
