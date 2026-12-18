const { validateEnvelope } = require('./validator');

const BACKOFF_MS = [1000, 2000, 4000];

/**
 * Subscribe to a routing key on the civiclink.events topic exchange.
 *
 * Topology is asserted idempotently on startup (exchanges, durable queue
 * `<service>.<routingKey>`, DLQ `<service>.dlq` and bindings).
 *
 * Message handling:
 *   - Malformed JSON / schema-invalid envelope:
 *       publish to the DLQ and ack, without invoking the handler.
 *   - Handler success: ack.
 *   - Handler failure: republish to the same queue with `x-retry + 1`
 *       after 1 s / 2 s / 4 s, acking the original message. After the third
 *       retry the message is published to `<service>.dlq` and acked.
 */
async function consume({ connection, service, routingKey, handler }) {
  const channel = await connection.createChannel();

  // Assert exchanges
  await channel.assertExchange('civiclink.events', 'topic', { durable: true });
  await channel.assertExchange('civiclink.dlx', 'direct', { durable: true });

  // Queue names
  const queueName = `${service}.${routingKey}`;
  const dlqName = `${service}.dlq`;

  // Assert DLQ
  await channel.assertQueue(dlqName, { durable: true });
  await channel.bindQueue(dlqName, 'civiclink.dlx', dlqName);

  // Assert main queue with DLX config
  await channel.assertQueue(queueName, {
    durable: true,
    arguments: {
      'x-dead-letter-exchange': 'civiclink.dlx',
      'x-dead-letter-routing-key': dlqName,
    },
  });
  await channel.bindQueue(queueName, 'civiclink.events', routingKey);

  async function routeToDlq(msg) {
    try {
      await channel.publish('civiclink.dlx', dlqName, msg.content, { persistent: true });
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error(`${service}: failed to publish to ${dlqName}:`, err.message);
    }
    channel.ack(msg);
  }

  // Consumer
  await channel.consume(queueName, async (msg) => {
    if (!msg) return;

    let envelope;
    try {
      envelope = JSON.parse(msg.content.toString());
    } catch (parseError) {
      // eslint-disable-next-line no-console
      console.error(`${service}: malformed JSON, routing to DLQ:`, parseError.message);
      await routeToDlq(msg);
      return;
    }

    // Validate envelope structure before invoking business logic
    try {
      validateEnvelope(envelope);
    } catch (validationError) {
      // eslint-disable-next-line no-console
      console.error(
        `${service}: schema-invalid envelope, routing to DLQ:`,
        validationError.message
      );
      await routeToDlq(msg);
      return;
    }

    const retryCount =
      (msg.properties && msg.properties.headers && msg.properties.headers['x-retry']) || 0;

    try {
      await handler(envelope);
      channel.ack(msg);
    } catch (handlerError) {
      // eslint-disable-next-line no-console
      console.error(`${service}: handler error for ${routingKey}:`, handlerError.message);

      if (retryCount < 3) {
        const backoffMs = BACKOFF_MS[retryCount] || BACKOFF_MS[BACKOFF_MS.length - 1];
        // Ack the original immediately; the delayed timer republishes it with
        // an incremented retry header.
        channel.ack(msg);
        setTimeout(() => {
          Promise.resolve()
            .then(() =>
              channel.publish(queueName, '', msg.content, {
                persistent: true,
                headers: { 'x-retry': retryCount + 1 },
              })
            )
            .catch((err) => {
              // eslint-disable-next-line no-console
              console.error(`${service}: failed to schedule retry:`, err.message);
            });
        }, backoffMs);
      } else {
        // After the third retry, route to the DLQ
        await routeToDlq(msg);
      }
    }
  });

  return {
    stop: () => channel.close(),
  };
}

module.exports = { consume };
