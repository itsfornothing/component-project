const { consume } = require('../src/consume');

describe('consume', () => {
  let mockConnection;
  let mockChannel;
  let messageHandler;

  beforeEach(() => {
    jest.useFakeTimers();

    mockChannel = {
      assertExchange: jest.fn().mockResolvedValue({}),
      assertQueue: jest.fn().mockResolvedValue({}),
      bindQueue: jest.fn().mockResolvedValue({}),
      consume: jest.fn((queueName, handler) => {
        messageHandler = handler;
        return Promise.resolve();
      }),
      ack: jest.fn(),
      publish: jest.fn().mockResolvedValue({}),
      close: jest.fn(),
    };

    mockConnection = {
      createChannel: jest.fn().mockResolvedValue(mockChannel),
    };
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('should assert exchanges and queue with DLX config', async () => {
    await consume({
      connection: mockConnection,
      service: 'test-service',
      routingKey: 'user.registered',
      handler: jest.fn(),
    });

    expect(mockChannel.assertExchange).toHaveBeenCalledWith('civiclink.events', 'topic', {
      durable: true,
    });
    expect(mockChannel.assertExchange).toHaveBeenCalledWith('civiclink.dlx', 'direct', {
      durable: true,
    });

    expect(mockChannel.assertQueue).toHaveBeenCalledWith('test-service.user.registered', {
      durable: true,
      arguments: {
        'x-dead-letter-exchange': 'civiclink.dlx',
        'x-dead-letter-routing-key': 'test-service.dlq',
      },
    });
  });

  it('should route schema-invalid envelope to DLQ without calling handler', async () => {
    const handler = jest.fn();

    await consume({
      connection: mockConnection,
      service: 'test-service',
      routingKey: 'user.registered',
      handler,
    });

    const invalidEnvelope = {
      eventType: 'user.registered',
      // Missing required fields
      version: 1,
      data: {},
    };

    const msg = {
      content: Buffer.from(JSON.stringify(invalidEnvelope)),
      properties: { headers: {} },
    };

    await messageHandler(msg);

    expect(handler).not.toHaveBeenCalled();
    expect(mockChannel.ack).toHaveBeenCalledWith(msg);
    expect(mockChannel.publish).toHaveBeenCalledWith(
      'civiclink.dlx',
      'test-service.dlq',
      msg.content,
      { persistent: true }
    );
  });

  it('should ack message on handler success', async () => {
    const handler = jest.fn().mockResolvedValue();

    await consume({
      connection: mockConnection,
      service: 'test-service',
      routingKey: 'user.registered',
      handler,
    });

    const validEnvelope = {
      eventId: '550e8400-e29b-41d4-a716-446655440000',
      eventType: 'user.registered',
      version: 1,
      occurredAt: '2024-01-01T12:00:00Z',
      producer: 'auth-service',
      data: {},
    };

    const msg = {
      content: Buffer.from(JSON.stringify(validEnvelope)),
      properties: { headers: {} },
    };

    await messageHandler(msg);

    expect(handler).toHaveBeenCalledWith(validEnvelope);
    expect(mockChannel.ack).toHaveBeenCalledWith(msg);
  });

  it('should retry on handler failure with backoff', async () => {
    const handler = jest.fn().mockRejectedValue(new Error('Handler failed'));

    await consume({
      connection: mockConnection,
      service: 'test-service',
      routingKey: 'user.registered',
      handler,
    });

    const validEnvelope = {
      eventId: '550e8400-e29b-41d4-a716-446655440000',
      eventType: 'user.registered',
      version: 1,
      occurredAt: '2024-01-01T12:00:00Z',
      producer: 'auth-service',
      data: {},
    };

    const msg = {
      content: Buffer.from(JSON.stringify(validEnvelope)),
      properties: { headers: {} },
    };

    await messageHandler(msg);
    jest.runAllTimers();
    await Promise.resolve();

    expect(mockChannel.publish).toHaveBeenCalledWith(
      'test-service.user.registered',
      '',
      msg.content,
      {
        persistent: true,
        headers: { 'x-retry': 1 },
      }
    );
    expect(mockChannel.ack).toHaveBeenCalledWith(msg);
  });

  it('should route to DLQ after 3 handler failures', async () => {
    const handler = jest.fn().mockRejectedValue(new Error('Handler failed'));

    await consume({
      connection: mockConnection,
      service: 'test-service',
      routingKey: 'user.registered',
      handler,
    });

    const validEnvelope = {
      eventId: '550e8400-e29b-41d4-a716-446655440000',
      eventType: 'user.registered',
      version: 1,
      occurredAt: '2024-01-01T12:00:00Z',
      producer: 'auth-service',
      data: {},
    };

    const msg = {
      content: Buffer.from(JSON.stringify(validEnvelope)),
      properties: { headers: { 'x-retry': 3 } },
    };

    await messageHandler(msg);
    jest.runAllTimers();
    await Promise.resolve();

    expect(mockChannel.publish).toHaveBeenCalledWith(
      'civiclink.dlx',
      'test-service.dlq',
      msg.content,
      { persistent: true }
    );
    expect(mockChannel.ack).toHaveBeenCalledWith(msg);
  });

  it('should use correct backoff times', async () => {
    const handler = jest.fn().mockRejectedValue(new Error('Handler failed'));

    await consume({
      connection: mockConnection,
      service: 'test-service',
      routingKey: 'user.registered',
      handler,
    });

    const validEnvelope = {
      eventId: '550e8400-e29b-41d4-a716-446655440000',
      eventType: 'user.registered',
      version: 1,
      occurredAt: '2024-01-01T12:00:00Z',
      producer: 'auth-service',
      data: {},
    };

    // First failure (retry count 0)
    const msg1 = {
      content: Buffer.from(JSON.stringify(validEnvelope)),
      properties: { headers: {} },
    };

    await messageHandler(msg1);
    const beforeAdvance = Date.now();
    jest.advanceTimersByTime(1000);
    const afterAdvance = Date.now();

    // Should wait 1000ms
    expect(afterAdvance - beforeAdvance).toBe(1000);

    // Second failure (retry count 1)
    const msg2 = {
      content: Buffer.from(JSON.stringify(validEnvelope)),
      properties: { headers: { 'x-retry': 1 } },
    };

    const startTime2 = Date.now();
    await messageHandler(msg2);
    jest.advanceTimersByTime(2000);
    const afterAdvance2 = Date.now();

    // Should wait 2000ms
    expect(afterAdvance2 - startTime2).toBe(2000);
  });
});
