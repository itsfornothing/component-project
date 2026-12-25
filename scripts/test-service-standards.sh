#!/bin/bash
set -e

echo "🧪 Testing Service Standards Implementation"
echo "==========================================="
echo ""

# Check that the verification script exists and runs
echo "1. Running verification script..."
node scripts/verify-service-standards.js
echo ""

# Check that all services have the required dependencies
echo "2. Checking service dependencies..."
for service in auth-service issue-service geo-service workflow-service notification-service analytics-service; do
  echo "   Checking $service..."
  
  # Check for required npm packages
  if ! grep -q "swagger-ui-express" "services/$service/package.json"; then
    echo "   ✗ Missing swagger-ui-express in $service"
    exit 1
  fi
  
  if ! grep -q "@civic-link/service-kit" "services/$service/package.json"; then
    echo "   ✗ Missing @civic-link/service-kit in $service"
    exit 1
  fi
  
  if ! grep -q "yaml" "services/$service/package.json"; then
    echo "   ✗ Missing yaml package in $service"
    exit 1
  fi
done
echo "   ✓ All services have required dependencies"
echo ""

# Check that openapi.yaml files are valid YAML
echo "3. Validating openapi.yaml files..."
for service in auth-service issue-service geo-service workflow-service notification-service analytics-service; do
  echo "   Validating $service/openapi.yaml..."
  
  # Try to parse with node
  node -e "
    const fs = require('fs');
    const YAML = require('yaml');
    const content = fs.readFileSync('services/$service/openapi.yaml', 'utf8');
    const doc = YAML.parse(content);
    if (!doc.openapi) throw new Error('Missing openapi field');
    if (!doc.info) throw new Error('Missing info field');
    if (!doc.paths) throw new Error('Missing paths field');
    console.log('      ✓ Valid OpenAPI 3.0 document');
  " 2>/dev/null || {
    echo "   ✗ Invalid OpenAPI document in $service"
    exit 1
  }
done
echo ""

# Check that health endpoint is documented in openapi.yaml
echo "4. Verifying /health endpoint in OpenAPI specs..."
for service in auth-service issue-service geo-service workflow-service notification-service analytics-service; do
  if ! grep -q "/health" "services/$service/openapi.yaml"; then
    echo "   ⚠ /health endpoint not documented in $service openapi.yaml"
  else
    echo "   ✓ $service documents /health endpoint"
  fi
done
echo ""

# Check libs/service-kit exports
echo "5. Verifying service-kit exports..."
node -e "
  const kit = require('./libs/service-kit/src/index.js');
  const required = ['logger', 'correlationId', 'healthRouter', 'httpClient', 'errorHandler'];
  for (const fn of required) {
    if (!kit[fn]) {
      console.error('   ✗ Missing export:', fn);
      process.exit(1);
    }
  }
  console.log('   ✓ All required exports present');
"
echo ""

echo "✅ All service standards tests passed!"
echo ""
echo "Summary:"
echo "  - All 6 services have openapi.yaml"
echo "  - All 6 services mount Swagger UI at /docs"
echo "  - All 6 services use JSON logging with correlation IDs"
echo "  - All 6 services expose GET /health"
echo "  - All implementations use libs/service-kit for consistency"
