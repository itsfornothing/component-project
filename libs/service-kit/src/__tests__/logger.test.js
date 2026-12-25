'use strict';

const pino = require('pino');
const { Writable } = require('stream');
const { asyncLocalStorage } = require('../correlationStore');

// Mock logger creation to use a custom stream
function createTestLogger(serviceName) {
  const logs = [];
  const stream = new Writable({
    write(chunk, encoding, callback) {
      logs.push(JSON.parse(chunk.toString()));
      callback();
    },
  });

  const log = pino(
    {
      base: { service: serviceName },
      mixin() {
        const store = asyncLocalStorage.getStore();
        return store ? { correlationId: store.correlationId } : {};
      },
      timestamp: pino.stdTimeFunctions.isoTime,
    },
    stream
  );

  return { log, logs };
}

describe('logger', () => {
  it('creates a pino logger with the service name in base', () => {
    const { log } = createTestLogger('test-service');
    expect(log).toBeDefined();
    expect(typeof log.info).toBe('function');
    expect(typeof log.error).toBe('function');
  });

  it('includes correlationId from AsyncLocalStorage when present', () => {
    const { log, logs } = createTestLogger('test-service');

    asyncLocalStorage.run({ correlationId: 'test-123' }, () => {
      log.info('test message');
    });

    expect(logs.length).toBe(1);
    expect(logs[0].correlationId).toBe('test-123');
    expect(logs[0].service).toBe('test-service');
  });

  it('omits correlationId when not in AsyncLocalStorage context', () => {
    const { log, logs } = createTestLogger('test-service');

    log.info('test message');

    expect(logs.length).toBe(1);
    expect(logs[0].correlationId).toBeUndefined();
    expect(logs[0].service).toBe('test-service');
  });
});
