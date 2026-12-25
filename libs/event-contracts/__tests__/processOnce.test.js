const fc = require('fast-check');
const { processOnce } = require('../src/processOnce');

describe('processOnce', () => {
  let mockPool;
  let mockClient;

  beforeEach(() => {
    mockClient = {
      query: jest.fn(),
      release: jest.fn(),
    };

    mockPool = {
      connect: jest.fn().mockResolvedValue(mockClient),
    };
  });

  it('should process envelope and call fn when not duplicate', async () => {
    const envelope = { eventId: '123' };
    const fn = jest.fn().mockResolvedValue();

    mockClient.query
      .mockResolvedValueOnce({}) // BEGIN
      .mockResolvedValueOnce({ rowCount: 1, rows: [{ event_id: '123' }] }) // INSERT
      .mockResolvedValueOnce({}); // COMMIT

    const result = await processOnce(mockPool, envelope, fn);

    expect(result).toBe('processed');
    expect(fn).toHaveBeenCalledWith(mockClient);
    expect(mockClient.query).toHaveBeenCalledWith('BEGIN');
    expect(mockClient.query).toHaveBeenCalledWith('COMMIT');
    expect(mockClient.release).toHaveBeenCalled();
  });

  it('should return duplicate when event already processed', async () => {
    const envelope = { eventId: '123' };
    const fn = jest.fn().mockResolvedValue();

    mockClient.query
      .mockResolvedValueOnce({}) // BEGIN
      .mockResolvedValueOnce({ rowCount: 0 }) // INSERT conflict
      .mockResolvedValueOnce({}); // COMMIT

    const result = await processOnce(mockPool, envelope, fn);

    expect(result).toBe('duplicate');
    expect(fn).not.toHaveBeenCalled();
    expect(mockClient.query).toHaveBeenCalledWith('COMMIT');
  });

  it('should rollback on error', async () => {
    const envelope = { eventId: '123' };
    const fn = jest.fn().mockRejectedValue(new Error('Side-effect failed'));

    mockClient.query
      .mockResolvedValueOnce({}) // BEGIN
      .mockResolvedValueOnce({ rowCount: 1, rows: [{ event_id: '123' }] }) // INSERT
      .mockResolvedValueOnce({}); // ROLLBACK

    await expect(processOnce(mockPool, envelope, fn)).rejects.toThrow('Side-effect failed');

    expect(mockClient.query).toHaveBeenCalledWith('ROLLBACK');
    expect(mockClient.release).toHaveBeenCalled();
  });

  it('should insert with correct event_id', async () => {
    const envelope = { eventId: 'test-event-id-456' };
    const fn = jest.fn().mockResolvedValue();

    mockClient.query
      .mockResolvedValueOnce({}) // BEGIN
      .mockResolvedValueOnce({ rowCount: 1, rows: [{ event_id: 'test-event-id-456' }] })
      .mockResolvedValueOnce({}); // COMMIT

    await processOnce(mockPool, envelope, fn);

    const insertCall = mockClient.query.mock.calls.find(
      (call) => call[0] && call[0].includes('INSERT INTO processed_events')
    );
    expect(insertCall[1]).toEqual(['test-event-id-456']);
  });

  describe('Feature: civic-link, Property 4: Event idempotency', () => {
    /**
     * **Property 4: Event idempotency (library level)**
     * **Validates: Requirements 25.2**
     *
     * When processOnce is invoked N times for the same eventId,
     * the side-effect function fn is called exactly once.
     */
    it('processOnce calls fn exactly once for duplicate eventId', async () => {
      fc.assert(
        fc.asyncProperty(fc.integer({ min: 2, max: 10 }), async (n) => {
          // Setup
          let callCount = 0;
          const mockPool = {
            connect: jest.fn().mockResolvedValue({
              query: jest.fn().mockImplementation(async (sql, params) => {
                if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
                  return {};
                }
                if (sql.includes('INSERT INTO processed_events')) {
                  callCount++;
                  if (callCount === 1) {
                    // First call succeeds
                    return { rowCount: 1, rows: [{ event_id: params[0] }] };
                  } else {
                    // Subsequent calls are conflicts
                    return { rowCount: 0 };
                  }
                }
                return {};
              }),
              release: jest.fn(),
            }),
          };

          const envelope = { eventId: 'unique-event-id' };
          let fnCallCount = 0;
          const fn = jest.fn().mockImplementation(async () => {
            fnCallCount++;
          });

          // Run processOnce N times
          const results = [];
          for (let i = 0; i < n; i++) {
            const result = await processOnce(mockPool, envelope, fn);
            results.push(result);
          }

          // Assert fn called exactly once
          expect(fnCallCount).toBe(1);

          // Assert exactly one 'processed' result
          const processedCount = results.filter((r) => r === 'processed').length;
          expect(processedCount).toBe(1);

          // Assert remaining results are 'duplicate'
          const duplicateCount = results.filter((r) => r === 'duplicate').length;
          expect(duplicateCount).toBe(n - 1);
        }),
        { numRuns: 100 }
      );
    });
  });
});
