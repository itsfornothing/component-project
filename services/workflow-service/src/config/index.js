'use strict';

function loadConfig() {
  const required = [
    'WORKFLOW_DATABASE_URL',
    'WORKFLOW_PORT',
    'RABBITMQ_URL',
    'AUTH_JWKS_URL',
  ];

  const missing = required.filter((key) => !process.env[key]);
  if (missing.length > 0) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  }

  return {
    database: {
      url: process.env.WORKFLOW_DATABASE_URL,
    },
    port: parseInt(process.env.WORKFLOW_PORT, 10),
    rabbitmq: {
      url: process.env.RABBITMQ_URL,
    },
    auth: {
      jwksUrl: process.env.AUTH_JWKS_URL,
    },
    issueServiceUrl: process.env.ISSUE_SERVICE_URL || 'http://issue-service:3002',
  };
}

module.exports = { loadConfig };
