const { v4: uuidv4 } = require('uuid');
const { validate } = require('./validator');

async function enqueue(client, routingKey, data) {
  // Validate data against schema
  validate(routingKey, data);

  // Build envelope with fresh eventId
  const envelope = {
    eventId: uuidv4(),
    eventType: routingKey,
    version: 1,
    occurredAt: new Date().toISOString(),
    producer: process.env.SERVICE_NAME || 'unknown',
    data,
  };

  // Insert into outbox using the caller's transaction client
  await client.query('INSERT INTO outbox (routing_key, payload) VALUES ($1, $2)', [
    routingKey,
    JSON.stringify(envelope),
  ]);

  return envelope;
}

module.exports = { enqueue };
