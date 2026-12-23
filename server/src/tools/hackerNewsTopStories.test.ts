import { afterEach, describe, expect, it, vi } from 'vitest';
import hackerNewsTopStories from './hackerNewsTopStories.js';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('hacker news top stories tool', () => {
  it('returns formatted top stories with titles, scores, and URLs', async () => {
    const fetchMock = vi.fn(async (input: string | URL | Request): Promise<Response> => {
      const url = String(input);
      if (url.endsWith('/topstories.json')) {
        return new Response(JSON.stringify([101, 102]));
      }
      if (url.endsWith('/item/101.json')) {
        return new Response(
          JSON.stringify({
            id: 101,
            title: 'Show HN: Fast TypeScript Runtime',
            score: 420,
            url: 'https://example.com',
          }),
        );
      }
      if (url.endsWith('/item/102.json')) {
        return new Response(
          JSON.stringify({
            id: 102,
            title: 'Ask HN: Favorite CLI tools?',
            score: 185,
          }),
        );
      }
      return new Response('Not Found', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const result: string = await hackerNewsTopStories.invoke({ limit: 2 });

    expect(result).toBe(
      [
        '1. Show HN: Fast TypeScript Runtime (score: 420) - https://example.com',
        '2. Ask HN: Favorite CLI tools? (score: 185) - https://news.ycombinator.com/item?id=102',
      ].join('\n'),
    );
    expect(fetchMock).toHaveBeenCalledWith(
      'https://hacker-news.firebaseio.com/v0/topstories.json',
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  it('skips deleted or missing items and caps item requests', async () => {
    const manyIds: number[] = Array.from({ length: 50 }, (_, idx) => idx + 1);
    const fetchMock = vi.fn(async (input: string | URL | Request): Promise<Response> => {
      const url = String(input);
      if (url.endsWith('/topstories.json')) {
        return new Response(JSON.stringify(manyIds));
      }
      if (url.endsWith('/item/1.json')) {
        return new Response(JSON.stringify(null));
      }
      if (url.endsWith('/item/2.json')) {
        return new Response(JSON.stringify({ id: 2, title: 'Deleted post', deleted: true }));
      }
      if (url.endsWith('/item/3.json')) {
        return new Response(
          JSON.stringify({
            id: 3,
            title: 'Valid Story',
            score: 99,
            url: 'https://example.com',
          }),
        );
      }
      return new Response(
        JSON.stringify({
          id: 4,
          title: 'Extra Buffered Story',
          score: 50,
          url: 'https://example.com',
        }),
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    const result: string = await hackerNewsTopStories.invoke({ limit: 1 });

    expect(result).toBe('1. Valid Story (score: 99) - https://example.com');
    expect(fetchMock).toHaveBeenCalledTimes(5);
  });

  it('throws a clear error on HTTP failure', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('Server Error', { status: 500 })));

    await expect(hackerNewsTopStories.invoke({})).rejects.toThrow(
      'Hacker News service returned HTTP 500.',
    );
  });

  it('throws a timeout error after 10 seconds', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new DOMException('Timed out', 'TimeoutError')));

    await expect(hackerNewsTopStories.invoke({})).rejects.toThrow(
      'Hacker News request timed out after 10 seconds.',
    );
  });

  it('throws on malformed top stories JSON', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ bad: true }))));

    await expect(hackerNewsTopStories.invoke({})).rejects.toThrow(
      'Malformed Hacker News top stories response.',
    );
  });
});
