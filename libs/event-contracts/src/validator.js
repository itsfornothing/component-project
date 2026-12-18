const Ajv = require('ajv');
const addFormats = require('ajv-formats');
const fs = require('fs');
const path = require('path');

class ValidationError extends Error {
  constructor(message, errors) {
    super(message);
    this.name = 'ValidationError';
    this.errors = errors;
  }
}

// Schema map
const schemaMap = {
  'user.registered': 'user.registered.v1.json',
  'user.updated': 'user.updated.v1.json',
  'report.submitted': 'report.submitted.v1.json',
  'report.assigned': 'report.assigned.v1.json',
  'report.status_changed': 'report.status_changed.v1.json',
};

// AJV instance with formats
const ajv = new Ajv({ allErrors: true });
addFormats(ajv);

// Cache for compiled validators
const validatorCache = new Map();

// Load envelope schema
const envelopeSchemaPath = path.join(__dirname, '../schemas/envelope.v1.json');
const envelopeSchema = JSON.parse(fs.readFileSync(envelopeSchemaPath, 'utf-8'));
const validateEnvelope = ajv.compile(envelopeSchema);

function getValidator(eventType) {
  if (validatorCache.has(eventType)) {
    return validatorCache.get(eventType);
  }

  const schemaFile = schemaMap[eventType];
  if (!schemaFile) {
    throw new Error(`Unknown eventType: ${eventType}`);
  }

  const schemaPath = path.join(__dirname, '../schemas', schemaFile);
  const schema = JSON.parse(fs.readFileSync(schemaPath, 'utf-8'));
  const validator = ajv.compile(schema);
  validatorCache.set(eventType, validator);
  return validator;
}

function validate(eventType, data) {
  const validator = getValidator(eventType);

  const isValid = validator(data);
  if (!isValid) {
    const errorMessages = validator.errors.map((err) => {
      return `${err.instancePath || 'root'}: ${err.message}`;
    });
    throw new ValidationError(
      `Validation failed for ${eventType}: ${errorMessages.join(', ')}`,
      validator.errors
    );
  }
}

function validateEnvelopeData(envelope) {
  const isValid = validateEnvelope(envelope);
  if (!isValid) {
    const errorMessages = validateEnvelope.errors.map((err) => {
      return `${err.instancePath || 'root'}: ${err.message}`;
    });
    throw new ValidationError(
      `Envelope validation failed: ${errorMessages.join(', ')}`,
      validateEnvelope.errors
    );
  }
}

module.exports = {
  validate,
  validateEnvelope: validateEnvelopeData,
  ValidationError,
};
