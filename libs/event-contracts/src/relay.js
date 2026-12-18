async function startRelay({ pool, connection, serviceName }) {
  const channel = await connection.createConfirmChannel();

  // Assert the exchange
  await channel.assertExchange('civiclink.events', 'topic', { durable: true });

  let running = false;
  let stopped = false;

  async function publish(row) {
    await new Promise((resolve, reject) => {
      channel.publish(
        'civiclink.events',
        row.routing_key,
        Buffer.from(JSON.stringify(row.payload)),
        { persistent: true },
        (err) => {
          if (err) {
            reject(err);
          } else {
            resolve();
          }
        }
      );
    });
  }

  async function processOutbox() {
    // Prevent overlapping runs when publishing is slow
    if (running || stopped) return;
    running = true;

    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      // Lock the batch for this transaction so another relay instance cannot
      // pick up the same unsent rows concurrently.
      const result = await client.query(
        'SELECT id, routing_key, payload FROM outbox WHERE sent_at IS NULL ORDER BY id LIMIT 50 FOR UPDATE SKIP LOCKED'
      );

      for (const row of result.rows) {
        try {
          await publish(row);
          await client.query('UPDATE outbox SET sent_at = NOW() WHERE id = $1', [row.id]);
        } catch (error) {
          // Leave the row unsent; it will be retried on the next loop iteration.
          // eslint-disable-next-line no-console
          console.error(`${serviceName}: failed to publish outbox row ${row.id}:`, error.message);
        }
      }

      await client.query('COMMIT');
    } catch (error) {
      try {
        await client.query('ROLLBACK');
      } catch (_rollbackError) {
        // ignore rollback failure; connection will be released
      }
      throw error;
    } finally {
      running = false;
      client.release();
    }
  }

  // Run every second
  const intervalId = setInterval(() => {
    processOutbox().catch((err) => {
      // eslint-disable-next-line no-console
      console.error(`${serviceName}: relay error:`, err.message);
    });
  }, 1000);

  return {
    stop: () => {
      stopped = true;
      clearInterval(intervalId);
      channel.close();
    },
  };
}

module.exports = { startRelay };
