import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

// Capture the interceptor callbacks registered by the real api module.
const mocks = vi.hoisted(() => {
  const requestHandlers = [];
  const responseHandlers = [];
  const instance = {
    interceptors: {
      request: {
        use: vi.fn((fn) => {
          requestHandlers.push(fn);
        }),
      },
      response: {
        use: vi.fn((onFulfilled, onRejected) => {
          responseHandlers.push({ onFulfilled, onRejected });
        }),
      },
    },
    post: vi.fn(),
  };
  return { instance, requestHandlers, responseHandlers };
});

vi.mock('axios', () => ({
  default: {
    create: vi.fn(() => mocks.instance),
  },
}));

import api, { setUnauthorizedHandler } from '../services/api.js';

describe('api service', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
  });

  afterEach(() => {
    setUnauthorizedHandler(null);
    localStorage.clear();
  });

  it('creates the axios instance and registers request/response interceptors', () => {
    expect(api).toBe(mocks.instance);
    expect(mocks.requestHandlers).toHaveLength(1);
    expect(mocks.responseHandlers).toHaveLength(1);
  });

  describe('request interceptor — Bearer token', () => {
    it('attaches Authorization header when token is in localStorage', () => {
      localStorage.setItem('token', 'test-jwt-token');
      const config = { headers: {} };

      const result = mocks.requestHandlers[0](config);

      expect(result.headers.Authorization).toBe('Bearer test-jwt-token');
      expect(result).toBe(config);
    });

    it('does not attach Authorization header when no token in localStorage', () => {
      const config = { headers: {} };

      mocks.requestHandlers[0](config);

      expect(config.headers.Authorization).toBeUndefined();
    });
  });

  describe('response interceptor — 401 handling', () => {
    it('clears token and calls handler on 401 response for non-login URL', async () => {
      localStorage.setItem('token', 'some-token');
      const handler = vi.fn();
      setUnauthorizedHandler(handler);

      const error = {
        response: { status: 401 },
        config: { url: '/api/reports' },
      };

      const onRejected = mocks.responseHandlers[0].onRejected;
      await expect(onRejected(error)).rejects.toBe(error);

      expect(localStorage.getItem('token')).toBeNull();
      expect(handler).toHaveBeenCalledOnce();
    });

    it('does NOT clear token or call handler on 401 from /auth/login', async () => {
      localStorage.setItem('token', 'some-token');
      const handler = vi.fn();
      setUnauthorizedHandler(handler);

      const error = {
        response: { status: 401 },
        config: { url: '/api/auth/login' },
      };

      const onRejected = mocks.responseHandlers[0].onRejected;
      await expect(onRejected(error)).rejects.toBe(error);

      expect(localStorage.getItem('token')).toBe('some-token');
      expect(handler).not.toHaveBeenCalled();
    });

    it('does not clear token or call handler for non-401 errors', async () => {
      localStorage.setItem('token', 'some-token');
      const handler = vi.fn();
      setUnauthorizedHandler(handler);

      const error = {
        response: { status: 500 },
        config: { url: '/api/reports' },
      };

      await expect(mocks.responseHandlers[0].onRejected(error)).rejects.toBe(error);

      expect(localStorage.getItem('token')).toBe('some-token');
      expect(handler).not.toHaveBeenCalled();
    });

    it('does not throw when unauthorized handler is not set', async () => {
      localStorage.setItem('token', 'some-token');
      const error = {
        response: { status: 401 },
        config: { url: '/api/reports' },
      };

      await expect(mocks.responseHandlers[0].onRejected(error)).rejects.toBe(error);
      expect(localStorage.getItem('token')).toBeNull();
    });

    it('passes successful responses through the onFulfilled handler', () => {
      const response = { data: { ok: true } };
      expect(mocks.responseHandlers[0].onFulfilled(response)).toBe(response);
    });
  });
});
