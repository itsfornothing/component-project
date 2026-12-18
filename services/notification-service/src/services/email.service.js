'use strict';

const nodemailer = require('nodemailer');
const { logger } = require('@civic-link/service-kit');

const log = logger('notification-service');

let _transporter = null;

/**
 * Returns the nodemailer transporter, creating it on first call.
 * Pass a custom transporter in tests to avoid real SMTP.
 */
function getTransporter(overrideTransporter) {
  if (overrideTransporter) return overrideTransporter;
  if (!_transporter) {
    _transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST || 'mailpit',
      port: parseInt(process.env.SMTP_PORT || '1025', 10),
      secure: false,
      ignoreTLS: true,
    });
  }
  return _transporter;
}

/**
 * Creates a fresh nodemailer transport from the given SMTP config.
 * @param {{ host: string, port: number, from: string }} smtpConfig
 */
function createTransporter(smtpConfig) {
  return nodemailer.createTransport({
    host: smtpConfig.host,
    port: smtpConfig.port,
    secure: false,
    ignoreTLS: true,
  });
}

/**
 * Sends an email. Retries up to 3 attempts with 1s/2s/4s exponential backoff.
 * Returns { success: true, attempts } or { success: false, attempts, error }.
 *
 * @param {{ to: string, subject: string, text: string, from: string }} mailOptions
 * @param {Object} [transporter] - Optional nodemailer transporter override
 * @returns {Promise<{ success: boolean, attempts: number, error?: Error }>}
 */
async function sendEmail(mailOptions, transporter) {
  const transport = getTransporter(transporter);
  const maxAttempts = 3;
  const delays = [1000, 2000, 4000];

  let lastError;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      await transport.sendMail(mailOptions);
      return { success: true, attempts: attempt };
    } catch (err) {
      lastError = err;
      log.warn({ err, attempt }, 'Email send attempt failed');

      if (attempt < maxAttempts) {
        await new Promise((resolve) => setTimeout(resolve, delays[attempt - 1]));
      }
    }
  }

  return { success: false, attempts: maxAttempts, error: lastError };
}

module.exports = { sendEmail, createTransporter, getTransporter };
