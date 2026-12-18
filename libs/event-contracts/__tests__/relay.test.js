const { startRelay } = require('../src/relay');

/** Flush pending microtasks for async relay work. */
async function flush() {
  for (let i = 0; i < 25; i++) {
    await Promise.resolve();
  }
}

describe('startRelay', () => {
  let mockPool;
  let mockConnection;
  let mockChannel;
  let mockClient;
  let outboxRows;

  beforeEach(() => {
    jest.useFakeTimers();

    outboxRows = [];

    mockClient = {
      query: jest.fn((sql) => {
        if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
          return Promise.resolve({});
        }
        if (sql.startsWith('SELECT id, routing_key, payload FROM outbox')) {
          return Promise.resolve({ rows: outboxRows });
        }
        if (sql.startsWith('UPDATE outbox')) {
          return Promise.resolve({ rowCount: 1 });
        }
        return Promise.resolve({});
      }),
      release: jest.fn(),
    };

    mockPool = {
      connect: jest.fn().mockResolvedValue(mockClient),
    };

    mockChannel = {
      assertExchange: jest.fn().mockResolvedValue({}),
      publish: jest.fn((exchange, routingKey, content, options, callback) => {
        // Simulate successful publish
        callback(null);
      }),
      close: jest.fn(),
    };

    mockConnection = {
      createConfirmChannel: jest.fn().mockResolvedValue(mockChannel),
    };
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
  });

  it('should assert the events exchange', async () => {
    const relay = await startRelay({
      pool: mockPool,
      connection: mockConnection,
      serviceName: 'test',
    });
    expect(mockChannel.assertExchange).toHaveBeenCalledWith('civiclink.events', 'topic', {
      durable: true,
    });
    relay.stop();
  });

  it('should process unsent outbox rows inside a locking transaction', async () => {
    outboxRows = [
      {
        id: 1,
        routing_key: 'user.registered',
        payload: { eventId: '123', data: {} },
      },
      {
        id: 2,
        routing_key: 'report.submitted',
        payload: { eventId: '456', data: {} },
      },
    ];

    const relay = await startRelay({
      pool: mockPool,
      connection: mockConnection,
      serviceName: 'test',
    });

    // Trigger the interval
    jest.advanceTimersByTime(1000);
    await flush();

    const sqlCalls = mockClient.query.mock.calls.map((c) => c[0]);
    expect(sqlCalls[0]).toBe('BEGIN');
    expect(mockClient.query).toHaveBeenCalledWith(
      'SELECT id, routing_key, payload FROM outbox WHERE sent_at IS NULL ORDER BY id LIMIT 50 FOR UPDATE SKIP LOCKED'
    );
    expect(mockChannel.publish).toHaveBeenCalledTimes(2);
    expect(mockClient.query).toHaveBeenCalledWith(
      'UPDATE outbox SET sent_at = NOW() WHERE id = $1',
      [1]
    );
    expect(mockClient.query).toHaveBeenCalledWith(
      'UPDATE outbox SET sent_at = NOW() WHERE id = $1',
      [2]
    );
    expect(sqlCalls[sqlCalls.length - 1]).toBe('COMMIT');
    relay.stop();
  });

  it('should leave row unsent when publish rejects', async () => {
    outboxRows = [
      {
        id: 1,
        routing_key: 'user.registered',
        payload: { eventId: '123', data: {} },
      },
    ];

    // Mock publish to fail
    mockChannel.publish.mockImplementation((exchange, routingKey, content, options, callback) => {
      callback(new Error('Publish failed'));
    });

    const relay = await startRelay({
      pool: mockPool,
      connection: mockConnection,
      serviceName: 'test',
    });

    // Trigger the interval
    jest.advanceTimersByTime(1000);
    await flush();

    // Should not update sent_at
    const updateCalls = mockClient.query.mock.calls.filter(
      (call) => call[0] && call[0].includes('UPDATE outbox')
    );
    expect(updateCalls).toHaveLength(0);
    relay.stop();
  });

  it('should mark rows as sent after successful publish', async () => {
    outboxRows = [
      {
        id: 1,
        routing_key: 'user.registered',
        payload: { eventId: '123', data: {} },
      },
    ];

    const relay = await startRelay({
      pool: mockPool,
      connection: mockConnection,
      serviceName: 'test',
    });

    // Trigger the interval
    jest.advanceTimersByTime(1000);
    await flush();

    expect(mockClient.query).toHaveBeenCalledWith(
      'UPDATE outbox SET sent_at = NOW() WHERE id = $1',
      [1]
    );
    relay.stop();
  });

  it('should process rows every second', async () => {
    outboxRows = [];

    const relay = await startRelay({
      pool: mockPool,
      connection: mockConnection,
      serviceName: 'test',
    });

    jest.advanceTimersByTime(1000);
    await flush();
    expect(mockPool.connect).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(1000);
    await flush();
    expect(mockPool.connect).toHaveBeenCalledTimes(2);

    jest.advanceTimersByTime(1000);
    await flush();
    expect(mockPool.connect).toHaveBeenCalledTimes(3);
    relay.stop();
  });

  it('should roll back and release the client when the query fails', async () => {
    mockClient.query.mockImplementation((sql) => {
      if (sql === 'BEGIN') return Promise.resolve({});
      if (sql === 'ROLLBACK') return Promise.resolve({});
      if (sql.startsWith('SELECT')) return Promise.reject(new Error('db down'));
      return Promise.resolve({});
    });

    const relay = await startRelay({
      pool: mockPool,
      connection: mockConnection,
      serviceName: 'test',
    });

    jest.advanceTimersByTime(1000);
    await flush();

    expect(mockClient.query).toHaveBeenCalledWith('ROLLBACK');
    expect(mockClient.release).toHaveBeenCalledTimes(1);
    relay.stop();
  });
});
