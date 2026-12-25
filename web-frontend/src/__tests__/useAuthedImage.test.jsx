import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { useAuthedImage } from '../hooks/useAuthedImage.js';

describe('useAuthedImage', () => {
  let fetchMock;
  let createObjectURL;
  let revokeObjectURL;

  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('token', 'test-token');
    fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      blob: async () => new Blob(['image-bytes']),
    });
    createObjectURL = vi.fn(() => 'blob:image-url');
    revokeObjectURL = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    URL.createObjectURL = createObjectURL;
    URL.revokeObjectURL = revokeObjectURL;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it('fetches with the stored Bearer token and revokes the object URL on unmount', async () => {
    const imageUrl = 'http://localhost:8080/api/reports/123/photo';
    const { result, unmount } = renderHook(() => useAuthedImage(imageUrl));

    await waitFor(() => expect(result.current.src).toBe('blob:image-url'));
    expect(fetchMock).toHaveBeenCalledWith(imageUrl, {
      headers: { Authorization: 'Bearer test-token' },
    });
    expect(createObjectURL).toHaveBeenCalledOnce();

    unmount();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:image-url');
  });

  it('does not fetch when url is null', () => {
    const { result } = renderHook(() => useAuthedImage(null));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(result.current.src).toBeNull();
  });

  it('reports an error when the response is not ok', async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, status: 404 });
    const { result } = renderHook(() =>
      useAuthedImage('http://localhost:8080/api/reports/missing/photo')
    );

    await waitFor(() => expect(result.current.error).toBeTruthy());
    expect(result.current.error.message).toMatch(/404/);
    expect(createObjectURL).not.toHaveBeenCalled();
  });
});
