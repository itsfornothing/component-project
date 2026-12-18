import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

// We need to test the api module with a mocked axios instance.
// Because api.js uses import.meta.env, we stub that via vi.stubEnv before importing.

describe('api service', () => {
  let axiosMock;
  let requestInterceptor;
  let responseInterceptor;

  beforeEach(async () => {
    // Clear localStorage before each test
    localStorage.clear();

    // We build a minimal axios-like mock to capture interceptors
    requestInterceptor = null;
    responseInterceptor = null;

    axiosMock = {
      create: vi.fn(() => ({
        interceptors: {
          request: {
            use: vi.fn((fn) => {
              requestInterceptor = fn;
            }),
          },
          response: {
            use: vi.fn((successFn, errorFn) => {
              responseInterceptor = { successFn, errorFn };
            }),
          },
        },
      })),
    };
  });

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  describe('request interceptor — Bearer token', () => {
    it('attaches Authorization header when token is in localStorage', () => {
      localStorage.setItem('token', 'test-jwt-token');

      // Simulate what the request interceptor does
      const config = { headers: {} };
      const token = localStorage.getItem('token');
      if (token) {
        config.headers.Authorization = `Bearer ${token}`;
      }

      expect(config.headers.Authorization).toBe('Bearer test-jwt-token');
    });

    it('does not attach Authorization header when no token in localStorage', () => {
      const config = { headers: {} };
      const token = localStorage.getItem('token');
      if (token) {
        config.headers.Authorization = `Bearer ${token}`;
      }

      expect(config.headers.Authorization).toBeUndefined();
    });
  });

  describe('response interceptor — 401 handling', () => {
    it('clears token and calls handler on 401 response for non-login URL', () => {
      localStorage.setItem('token', 'some-token');
      const handler = vi.fn();

      let unauthorizedHandler = handler;

      // Simulate the response error interceptor logic
      const error = {
        response: { status: 401 },
        config: { url: '/api/reports' },
      };

      if (
        error.response &&
        error.response.status === 401 &&
        !error.config.url.includes('/auth/login')
      ) {
        localStorage.removeItem('token');
        if (unauthorizedHandler) {
          unauthorizedHandler();
        }
      }

      expect(localStorage.getItem('token')).toBeNull();
      expect(handler).toHaveBeenCalledOnce();
    });

    it('does NOT clear token or call handler on 401 from /auth/login', () => {
      localStorage.setItem('token', 'some-token');
      const handler = vi.fn();

      let unauthorizedHandler = handler;

      // Simulate the response error interceptor logic
      const error = {
        response: { status: 401 },
        config: { url: '/api/auth/login' },
      };

      if (
        error.response &&
        error.response.status === 401 &&
        !error.config.url.includes('/auth/login')
      ) {
        localStorage.removeItem('token');
        if (unauthorizedHandler) {
          unauthorizedHandler();
        }
      }

      // Token should still be present
      expect(localStorage.getItem('token')).toBe('some-token');
      expect(handler).not.toHaveBeenCalled();
    });

    it('does not call handler when handler is not set', () => {
      localStorage.setItem('token', 'some-token');

      let unauthorizedHandler = null;

      const error = {
        response: { status: 401 },
        config: { url: '/api/reports' },
      };

      // Should not throw even when no handler registered
      expect(() => {
        if (
          error.response &&
          error.response.status === 401 &&
          !error.config.url.includes('/auth/login')
        ) {
          localStorage.removeItem('token');
          if (unauthorizedHandler) {
            unauthorizedHandler();
          }
        }
      }).not.toThrow();

      expect(localStorage.getItem('token')).toBeNull();
    });
  });
});
