'use strict';

function loadConfig() {
  const required = [
    'NOTIFICATION_DATABASE_URL',
    'NOTIFICATION_PORT',
    'RABBITMQ_URL',
    'AUTH_JWKS_URL',
  ];

  const missing = required.filter((key) => !process.env[key]);
  if (missing.length > 0) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  }

  return {
    database: {
      url: process.env.NOTIFICATION_DATABASE_URL,
    },
    port: parseInt(process.env.NOTIFICATION_PORT, 10),
    rabbitmq: {
      url: process.env.RABBITMQ_URL,
    },
    auth: {
      jwksUrl: process.env.AUTH_JWKS_URL,
    },
    smtp: {
      host: process.env.SMTP_HOST || 'mailpit',
      port: parseInt(process.env.SMTP_PORT || '1025', 10),
      from: process.env.MAIL_FROM || 'no-reply@civiclink.local',
    },
  };
}

module.exports = { loadConfig };
