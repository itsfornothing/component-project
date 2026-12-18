'use strict';

function loadConfig() {
  const required = [
    'ANALYTICS_DATABASE_URL',
    'RABBITMQ_URL',
    'AUTH_JWKS_URL',
  ];

  const missing = required.filter((key) => !process.env[key]);
  if (missing.length > 0) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  }

  return {
    database: {
      url: process.env.ANALYTICS_DATABASE_URL,
    },
    port: parseInt(process.env.ANALYTICS_PORT || '3006', 10),
    rabbitmq: {
      url: process.env.RABBITMQ_URL,
    },
    auth: {
      jwksUrl: process.env.AUTH_JWKS_URL,
    },
  };
}

module.exports = { loadConfig };
