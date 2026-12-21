import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import NotificationBell, {
  UNREAD_POLL_INTERVAL_MS,
} from '../components/NotificationBell.jsx';
import api from '../services/api.js';

vi.mock('../services/api.js', () => ({
  default: { get: vi.fn(), patch: vi.fn(), post: vi.fn() },
}));

const auth = vi.hoisted(() => ({
  state: {
    isAuthenticated: true,
    user: { sub: 'user-1', role: 'citizen' },
    token: 'token-1',
    logout: vi.fn(),
  },
}));

vi.mock('../context/AuthContext.jsx', () => ({
  useAuth: () => auth.state,
  AuthProvider: ({ children }) => children,
}));

function renderBell() {
  return render(
    <MemoryRouter>
      <NotificationBell />
    </MemoryRouter>
  );
}

async function flushPromises() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

describe('NotificationBell (FR-UI-05, Req 22.1-22.2)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    api.get.mockReset();
    api.get.mockResolvedValue({ data: { count: 3 } });
    auth.state = {
      isAuthenticated: true,
      user: { sub: 'user-1', role: 'citizen' },
      token: 'token-1',
      logout: vi.fn(),
    };
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('polls on mount and every 30,000 ms while authenticated', async () => {
    expect(UNREAD_POLL_INTERVAL_MS).toBe(30_000);

    renderBell();
    await flushPromises();

    expect(api.get).toHaveBeenCalledWith('/api/notifications/unread-count');
    expect(screen.getByTestId('unread-count')).toHaveTextContent('3');

    api.get.mockClear();

    await act(async () => {
      vi.advanceTimersByTime(UNREAD_POLL_INTERVAL_MS);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(api.get).toHaveBeenCalledTimes(1);
    expect(api.get).toHaveBeenCalledWith('/api/notifications/unread-count');

    api.get.mockClear();
    await act(async () => {
      vi.advanceTimersByTime(UNREAD_POLL_INTERVAL_MS - 1);
    });
    expect(api.get).not.toHaveBeenCalled();
  });

  it('clears interval on logout', async () => {
    const { rerender } = renderBell();
    await flushPromises();
    expect(api.get).toHaveBeenCalledTimes(1);

    api.get.mockClear();
    auth.state = { ...auth.state, isAuthenticated: false, token: null, user: null };

    rerender(
      <MemoryRouter>
        <NotificationBell />
      </MemoryRouter>
    );
    await flushPromises();

    await act(async () => {
      vi.advanceTimersByTime(UNREAD_POLL_INTERVAL_MS * 2);
    });

    expect(api.get).not.toHaveBeenCalled();
    expect(screen.queryByTestId('unread-count')).not.toBeInTheDocument();
  });

  it('clears interval on unmount', async () => {
    const { unmount } = renderBell();
    await flushPromises();
    expect(api.get).toHaveBeenCalledTimes(1);

    api.get.mockClear();
    unmount();

    await act(async () => {
      vi.advanceTimersByTime(UNREAD_POLL_INTERVAL_MS * 2);
    });

    expect(api.get).not.toHaveBeenCalled();
  });
});
