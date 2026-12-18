async function processOnce(pool, envelope, fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Try to insert into processed_events
    const result = await client.query(
      `INSERT INTO processed_events (event_id, processed_at) 
       VALUES ($1, NOW()) 
       ON CONFLICT (event_id) DO NOTHING 
       RETURNING event_id`,
      [envelope.eventId]
    );

    if (result.rowCount === 0) {
      // Already processed - duplicate
      await client.query('COMMIT');
      return 'duplicate';
    }

    // Call the side-effect function
    await fn(client);

    await client.query('COMMIT');
    return 'processed';
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

module.exports = { processOnce };
