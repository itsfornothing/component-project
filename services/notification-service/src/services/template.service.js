'use strict';

const fs = require('fs');
const path = require('path');

const TEMPLATES_DIR = path.join(__dirname, '../../templates');

/**
 * Renders a plain-text email template by substituting {{variable}} placeholders.
 * Throws an error if a placeholder in the template has no corresponding variable.
 *
 * @param {string} templateName - e.g. 'user.registered' (without .txt)
 * @param {Object} variables - key/value pairs for substitution
 * @returns {string} Rendered template text
 */
function renderTemplate(templateName, variables) {
  const filePath = path.join(TEMPLATES_DIR, `${templateName}.txt`);

  if (!fs.existsSync(filePath)) {
    throw new Error(`Template not found: ${templateName}`);
  }

  const template = fs.readFileSync(filePath, 'utf8');

  // Find all {{variable}} placeholders
  const placeholderPattern = /\{\{(\w+)\}\}/g;
  const placeholders = [];
  let match;
  while ((match = placeholderPattern.exec(template)) !== null) {
    placeholders.push(match[1]);
  }

  // Validate all placeholders have values
  const missing = placeholders.filter(
    (key) => !(key in variables) || variables[key] === undefined
  );
  if (missing.length > 0) {
    throw new Error(
      `Template '${templateName}' is missing variables: ${missing.join(', ')}`
    );
  }

  // Replace all placeholders
  return template.replace(/\{\{(\w+)\}\}/g, (_, key) => String(variables[key]));
}

module.exports = { renderTemplate };
