'use strict';

const { connectWithBackoff } = require('../backoff');

describe('connectWithBackoff', () => {
  let delays;
  let setTimeoutSpy;
  let consoleErrorSpy;

  beforeEach(() => {
    delays = [];
    // Fire timers immediately while recording the requested delay so tests
    // never wait out the real 1–30 s backoff schedule.
    setTimeoutSpy = jest.spyOn(global, 'setTimeout').mockImplementation((cb, ms) => {
      delays.push(ms);
      cb();
      return 0;
    });
    consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    setTimeoutSpy.mockRestore();
    consoleErrorSpy.mockRestore();
  });

  it('resolves immediately when fn succeeds on the first attempt', async () => {
    const fn = jest.fn().mockResolvedValue('ok');

    const result = await connectWithBackoff(fn);

    expect(result).toBe('ok');
    expect(fn).toHaveBeenCalledTimes(1);
    expect(delays).toEqual([]);
  });

  it('retries after 1 s, then 2 s and succeeds on the third attempt', async () => {
    const fn = jest
      .fn()
      .mockRejectedValueOnce(new Error('fail 1'))
      .mockRejectedValueOnce(new Error('fail 2'))
      .mockResolvedValue('connected');

    const result = await connectWithBackoff(fn);

    expect(result).toBe('connected');
    expect(fn).toHaveBeenCalledTimes(3);
    expect(delays).toEqual([1000, 2000]);
  });

  it('uses the correct delay sequence: 1s, 2s, 4s, 8s, 16s, then 30s cap', async () => {
    const ATTEMPT_COUNT = 7; // one more than unique delays to verify capping
    let calls = 0;
    const fn = jest.fn().mockImplementation(() => {
      calls++;
      if (calls <= ATTEMPT_COUNT) return Promise.reject(new Error('fail'));
      return Promise.resolve('done');
    });

    const result = await connectWithBackoff(fn);

    expect(result).toBe('done');
    expect(fn).toHaveBeenCalledTimes(ATTEMPT_COUNT + 1);
    expect(delays).toEqual([1000, 2000, 4000, 8000, 16000, 30000, 30000]);
  });

  it('returns the resolved value from fn', async () => {
    const fn = jest.fn().mockResolvedValue({ connection: true });
    const result = await connectWithBackoff(fn);
    expect(result).toEqual({ connection: true });
  });
});
