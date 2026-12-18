'use strict';

function loadConfig() {
  const required = [
    'AUTH_DATABASE_URL',
    'AUTH_PORT',
    'RABBITMQ_URL',
    'JWT_PRIVATE_KEY_PATH',
    'JWT_PUBLIC_KEY_PATH',
    'AUTH_JWKS_URL',
    'ADMIN_EMAIL',
    'ADMIN_PASSWORD',
  ];

  const missing = required.filter((key) => !process.env[key]);
  if (missing.length > 0) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  }

  return {
    database: {
      url: process.env.AUTH_DATABASE_URL,
    },
    port: parseInt(process.env.AUTH_PORT, 10),
    rabbitmq: {
      url: process.env.RABBITMQ_URL,
    },
    jwt: {
      privateKeyPath: process.env.JWT_PRIVATE_KEY_PATH,
      publicKeyPath: process.env.JWT_PUBLIC_KEY_PATH,
      jwksUrl: process.env.AUTH_JWKS_URL,
    },
    admin: {
      email: process.env.ADMIN_EMAIL,
      password: process.env.ADMIN_PASSWORD,
    },
  };
}

module.exports = { loadConfig };
