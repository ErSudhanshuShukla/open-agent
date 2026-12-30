import { beforeEach, describe, expect, it, vi } from 'vitest';
import { streamMessage } from './chats.ts';
import { exportUserData, request, setAccessToken, setUnauthorizedHandler } from './client.ts';

const success = <T>(data: T, status = 200) =>
  new Response(JSON.stringify({ success: true, message: 'ok', data }), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
const failure = (status: number) =>
  new Response(
    JSON.stringify({
      success: false,
      message: 'Unauthorized',
      error: { code: 'INVALID_TOKEN', details: [] },
    }),
    {
      status,
      headers: { 'Content-Type': 'application/json' },
    },
  );

describe('API client refresh handling', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
    setAccessToken(null);
    setUnauthorizedHandler(() => undefined);
  });

  it('refreshes and retries after a 401', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(failure(401))
      .mockResolvedValueOnce(success({ accessToken: 'fresh' }))
      .mockResolvedValueOnce(success({ chats: [] }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(request<{ chats: unknown[] }>('/chats')).resolves.toEqual({ chats: [] });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    const retryHeaders = fetchMock.mock.calls[2]?.[1]?.headers as Headers;
    expect(retryHeaders.get('Authorization')).toBe('Bearer fresh');
  });

  it('shares one refresh request between parallel 401 responses', async () => {
    let resolveRefresh!: (response: Response) => void;
    let chatCalls = 0;
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      if (String(input) === '/api/auth/refresh') {
        return new Promise<Response>((resolve) => {
          resolveRefresh = resolve;
        });
      }
      if (String(input) === '/api/chats' && chatCalls++ < 2) return Promise.resolve(failure(401));
      return Promise.resolve(success({ chats: [] }));
    });
    vi.stubGlobal('fetch', fetchMock);

    const first = request('/chats');
    const second = request('/chats');
    await vi.waitFor(() =>
      expect(fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/auth/refresh'))).toHaveLength(1),
    );
    resolveRefresh(success({ accessToken: 'shared' }));
    await expect(Promise.all([first, second])).resolves.toEqual([{ chats: [] }, { chats: [] }]);
    expect(fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/auth/refresh'))).toHaveLength(1);
  });

  it('clears auth and reports failure when refresh is rejected', async () => {
    const signedOut = vi.fn();
    setUnauthorizedHandler(signedOut);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(failure(401)).mockResolvedValueOnce(failure(401)));

    await expect(request('/chats')).rejects.toMatchObject({ status: 401 });
    expect(signedOut).toHaveBeenCalledOnce();
  });

  it('clears auth when the retry after refresh also returns 401', async () => {
    const signedOut = vi.fn();
    setUnauthorizedHandler(signedOut);
    setAccessToken('expired');

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(failure(401))
      .mockResolvedValueOnce(success({ accessToken: 'fresh' }))
      .mockResolvedValueOnce(failure(401))
      .mockResolvedValueOnce(success({ chats: [] }));

    vi.stubGlobal('fetch', fetchMock);

    await expect(request('/chats')).rejects.toMatchObject({ status: 401 });
    expect(signedOut).toHaveBeenCalledOnce();

    await expect(request('/chats')).resolves.toEqual({ chats: [] });

    const nextRequestHeaders = fetchMock.mock.calls[3]?.[1]?.headers as Headers;
    expect(nextRequestHeaders.get('Authorization')).toBeNull();
  });

  it('passes AbortSignal through streamMessage including on 401 retry', async () => {
    setAccessToken('expired');
    const controller = new AbortController();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(failure(401))
      .mockResolvedValueOnce(success({ accessToken: 'fresh' }))
      .mockResolvedValueOnce(new Response('', { status: 200, headers: { 'Content-Type': 'text/event-stream' } }));
    vi.stubGlobal('fetch', fetchMock);

    await streamMessage('Hello', 'chat-1', undefined, undefined, undefined, controller.signal);

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[0]?.[1]?.signal).toBe(controller.signal);
    expect(fetchMock.mock.calls[2]?.[1]?.signal).toBe(controller.signal);
  });
});

describe('exportUserData size limit', () => {
  it('aborts and rejects when the export exceeds maxBytes', async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('123456'));
        controller.enqueue(new TextEncoder().encode('789012'));
        controller.close();
      },
    });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(new Response(stream, { status: 200 })));

    await expect(exportUserData(10)).rejects.toMatchObject({
      status: 413,
      message: 'Export exceeds the maximum allowed size',
    });
  });
});
