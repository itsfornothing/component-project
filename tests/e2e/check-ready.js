/**
 * Check if CivicLink services are ready for E2E tests
 */

const axios = require('axios');

const SERVICES = [
  { name: 'API Gateway', url: 'http://localhost:8080/api/auth/login', method: 'post' },
  { name: 'Auth Service', url: 'http://localhost:3001/health' },
  { name: 'Issue Service', url: 'http://localhost:3002/health' },
  { name: 'Geo Service', url: 'http://localhost:3003/health' },
  { name: 'Workflow Service', url: 'http://localhost:3004/health' },
  { name: 'Notification Service', url: 'http://localhost:3005/health' },
  { name: 'Analytics Service', url: 'http://localhost:3006/health' },
  { name: 'Mailpit', url: 'http://localhost:8025/api/v1/messages' },
];

async function checkService(service) {
  try {
    if (service.method === 'post') {
      // For endpoints that require POST, just check they respond (even with error is ok)
      await axios.post(service.url, {}, { timeout: 5000, validateStatus: () => true });
    } else {
      const response = await axios.get(service.url, { timeout: 5000 });
      if (response.status !== 200) {
        throw new Error(`HTTP ${response.status}`);
      }
    }
    console.log(`✓ ${service.name}`);
    return true;
  } catch (error) {
    console.log(`✗ ${service.name}: ${error.message}`);
    return false;
  }
}

async function main() {
  console.log('Checking CivicLink services...\n');

  const results = await Promise.all(SERVICES.map(checkService));
  const allReady = results.every((r) => r);

  console.log();
  if (allReady) {
    console.log('✓ All services ready for E2E tests');
    process.exit(0);
  } else {
    console.log('✗ Some services are not ready');
    console.log('\nPlease start services with: docker compose up --build');
    process.exit(1);
  }
}

main();
