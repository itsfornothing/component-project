import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import AuthContext from '../context/AuthContext.jsx';
import NotificationBell, { UNREAD_POLL_INTERVAL_MS } from '../components/NotificationBell.jsx';

vi.mock('../services/api.js', () => ({
  default: {
    get: vi.fn(),
    interceptors: {
      request: { use: vi.fn() },
      response: { use: vi.fn() },
    },
  },
}));

import api from '../services/api.js';

const authValue = (isAuthenticated = true) => ({
  isAuthenticated,
  user: isAuthenticated ? { sub: 'u1', role: 'citizen' } : null,
  token: isAuthenticated ? 'token' : null,
  login: vi.fn(),
  logout: vi.fn(),
});

function renderBell(isAuthenticated = true) {
  const utils = render(
    <AuthContext.Provider value={authValue(isAuthenticated)}>
      <MemoryRouter>
        <NotificationBell />
      </MemoryRouter>
    </AuthContext.Provider>
  );
  return {
    ...utils,
    setAuth(next) {
      utils.rerender(
        <AuthContext.Provider value={authValue(next)}>
          <MemoryRouter>
            <NotificationBell />
          </MemoryRouter>
        </AuthContext.Provider>
      );
    },
  };
}

describe('NotificationBell', () => {
  let intervalCallback;
  let setIntervalSpy;
  let clearIntervalSpy;

  beforeEach(() => {
    vi.clearAllMocks();
    intervalCallback = null;
    const realSetInterval = globalThis.setInterval;
    const realClearInterval = globalThis.clearInterval;
    setIntervalSpy = vi.spyOn(globalThis, 'setInterval').mockImplementation((fn, ms, ...args) => {
      if (ms === UNREAD_POLL_INTERVAL_MS) {
        intervalCallback = fn;
        return 4242;
      }
      return realSetInterval(fn, ms, ...args);
    });
    clearIntervalSpy = vi.spyOn(globalThis, 'clearInterval').mockImplementation((id) => {
      if (id === 4242) return undefined;
      return realClearInterval(id);
    });
    api.get.mockResolvedValue({ data: { count: 3 } });
  });

  afterEach(() => {
    setIntervalSpy.mockRestore();
    clearIntervalSpy.mockRestore();
  });

  it('polls unread count on mount and every 30 000 ms while authenticated', async () => {
    renderBell();
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/api/notifications/unread-count'));
    expect(setIntervalSpy).toHaveBeenCalledWith(expect.any(Function), 30_000);
    expect(await screen.findByTestId('unread-count')).toHaveTextContent('3');

    api.get.mockResolvedValueOnce({ data: { count: 5 } });
    intervalCallback();
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2));
    expect(await screen.findByTestId('unread-count')).toHaveTextContent('5');
  });

  it('clears the polling interval when the user logs out', async () => {
    const { setAuth, unmount } = renderBell(true);
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    expect(setIntervalSpy.mock.calls.filter(([, ms]) => ms === 30_000)).toHaveLength(1);

    setAuth(false);
    expect(clearIntervalSpy).toHaveBeenCalledWith(4242);
    unmount();
    expect(clearIntervalSpy).toHaveBeenCalledWith(4242);
  });

  it('clears the polling interval on unmount', async () => {
    const { unmount } = renderBell(true);
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    unmount();
    expect(clearIntervalSpy).toHaveBeenCalledWith(4242);
  });
});
