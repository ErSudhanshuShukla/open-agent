import { afterEach, describe, expect, it, vi } from 'vitest';
import { request, setAccessToken, setUnauthorizedHandler } from './client.ts';

const reply = (status: number, data: unknown = {}) =>
  new Response(
    JSON.stringify(
      status === 200
        ? { success: true, message: 'ok', data }
        : { success: false, message: 'invalid', error: { code: 'INVALID_TOKEN', details: [] } },
    ),
    { status },
  );

afterEach(() => {
  vi.unstubAllGlobals();
  setAccessToken(null);
  setUnauthorizedHandler(() => undefined);
});

describe.each([
  ['/auth/me', 'PATCH'],
  ['/auth/change-password', 'POST'],
])('expired token on %s', (path, method) => {
  it('refreshes and retries once', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(reply(401))
      .mockResolvedValueOnce(reply(200, { accessToken: 'new' }))
      .mockResolvedValueOnce(reply(200, { done: true }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(request(path, { method })).resolves.toEqual({ done: true });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[1][0]).toBe('/api/auth/refresh');
  });

  it('signs out if the retry is also 401', async () => {
    const onUnauthorized = vi.fn();
    setUnauthorizedHandler(onUnauthorized);
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(reply(401))
        .mockResolvedValueOnce(reply(200, { accessToken: 'new' }))
        .mockResolvedValueOnce(reply(401)),
    );

    await expect(request(path, { method })).rejects.toThrow('invalid');
    expect(onUnauthorized).toHaveBeenCalled();
  });
});
