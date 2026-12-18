'use strict';

function loadConfig() {
  const required = [
    'ISSUE_DATABASE_URL',
    'ISSUE_PORT',
    'RABBITMQ_URL',
    'GEO_SERVICE_URL',
    'AUTH_JWKS_URL',
  ];

  const missing = required.filter((key) => !process.env[key]);
  if (missing.length > 0) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  }

  return {
    database: {
      url: process.env.ISSUE_DATABASE_URL,
    },
    port: parseInt(process.env.ISSUE_PORT, 10),
    rabbitmq: {
      url: process.env.RABBITMQ_URL,
    },
    geoServiceUrl: process.env.GEO_SERVICE_URL,
    auth: {
      jwksUrl: process.env.AUTH_JWKS_URL,
    },
    uploadsDir: process.env.UPLOADS_DIR || '/app/uploads',
  };
}

module.exports = { loadConfig };
