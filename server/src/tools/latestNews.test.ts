import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import latestNews from './latestNews.js';

const feed = (items = '') =>
  new Response(
    `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>Google News</title>${items}</channel></rss>`,
  );

const item = (
  title: string,
  link: string,
  source = 'Publisher',
  publishedAt = 'Sat, 19 Dec 2026 13:15:00 GMT',
) =>
  `<item><title>${title}</title><link>${link}</link><source url="https://publisher.example.com">${source}</source><pubDate>${publishedAt}</pubDate></item>`;

describe('latest news tool', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('searches Google News RSS and returns useful article fields', async () => {
    vi.mocked(fetch).mockResolvedValue(
      feed(
        item(
          'India technology update',
          'https://news.google.com/rss/articles/story123?oc=5&amp;hl=en-IN',
          'Tech Publisher',
        ),
      ),
    );

    const result = await latestNews.invoke({
      query: 'latest technology news',
      limit: 3,
    });

    const [requestUrl, options] = vi.mocked(fetch).mock.calls[0];
    const searchUrl = new URL(String(requestUrl));

    expect(JSON.parse(result)).toEqual([
      {
        title: 'India technology update',
        url: 'https://news.google.com/rss/articles/story123?oc=5&hl=en-IN',
        source: 'publisher.example.com',
        publishedAt: 'Sat, 19 Dec 2026 13:15:00 GMT',
      },
    ]);

    expect(searchUrl.origin + searchUrl.pathname).toBe(
      'https://news.google.com/rss/search',
    );
    expect(searchUrl.searchParams.get('q')).toBe(
      'latest technology news when:7d',
    );
    expect(searchUrl.searchParams.get('hl')).toBe('en-IN');
    expect(searchUrl.searchParams.get('gl')).toBe('IN');
    expect(searchUrl.searchParams.get('ceid')).toBe('IN:en');
    expect(options).toEqual({ signal: expect.any(AbortSignal) });
  });

  it('decodes XML entities and CDATA titles', async () => {
    vi.mocked(fetch).mockResolvedValue(
      feed(
        item(
          "Markets&#39; rally &amp; more",
          'https://news.example.com/a',
        ) +
          item(
            'India&apos;s economy &#65; &#x42;',
            'https://news.example.com/b',
          ) +
          '<item><title><![CDATA[Chips & chips]]></title><link>https://news.example.com/c</link></item>',
      ),
    );

    const result = JSON.parse(await latestNews.invoke({ query: 'markets' }));

    expect(result.map((article: { title: string }) => article.title)).toEqual([
      "Markets' rally & more",
      "India's economy A B",
      'Chips & chips',
    ]);
  });

  it('supports attributes on title tags', async () => {
    vi.mocked(fetch).mockResolvedValue(
      feed(
        '<item><title type="text">Technology update</title><link>https://news.example.com/a</link></item>',
      ),
    );

    const result = JSON.parse(await latestNews.invoke({ query: 'technology' }));

    expect(result[0].title).toBe('Technology update');
  });

  it('caps returned articles at 10 and skips items without a title or valid link', async () => {
    const invalid = [
      '<item><link>https://missing-title.example.com/article</link></item>',
      '<item><title>Bad link</title><link>not a url</link></item>',
    ].join('');

    const valid = Array.from({ length: 12 }, (_, index) =>
      item(
        `Technology article ${index}`,
        `https://news${index}.example.com/article`,
      ),
    ).join('');

    vi.mocked(fetch).mockResolvedValue(feed(invalid + valid));

    const result = JSON.parse(
      await latestNews.invoke({ query: 'technology', limit: 10 }),
    );

    expect(result).toHaveLength(10);
  });

  it('sorts articles newest first before applying the requested limit', async () => {
    vi.mocked(fetch).mockResolvedValue(
      feed(
        item(
          'Oldest article',
          'https://news.example.com/oldest',
          'Publisher',
          'Fri, 18 Dec 2026 13:15:00 GMT',
        ) +
          item(
            'Middle article',
            'https://news.example.com/middle',
            'Publisher',
            'Sat, 19 Dec 2026 13:15:00 GMT',
          ) +
          item(
            'Newest article',
            'https://news.example.com/newest',
            'Publisher',
            'Sun, 20 Dec 2026 13:15:00 GMT',
          ),
      ),
    );

    const result = JSON.parse(
      await latestNews.invoke({ query: 'technology', limit: 2 }),
    );

    expect(result.map((article: { title: string }) => article.title)).toEqual([
      'Newest article',
      'Middle article',
    ]);
  });

  it('places missing and invalid publication dates last', async () => {
    vi.mocked(fetch).mockResolvedValue(
      feed(
        item(
          'Invalid date article',
          'https://news.example.com/invalid',
          'Publisher',
          'invalid-date',
        ) +
          item(
            'Newest article',
            'https://news.example.com/newest',
            'Publisher',
            'Sun, 20 Dec 2026 13:15:00 GMT',
          ) +
          '<item><title>No date article</title><link>https://news.example.com/no-date</link></item>',
      ),
    );

    const result = JSON.parse(
      await latestNews.invoke({ query: 'technology', limit: 3 }),
    );

    expect(result.map((article: { title: string }) => article.title)).toEqual([
      'Newest article',
      'Invalid date article',
      'No date article',
    ]);
  });

  it('returns a clear error for empty results', async () => {
    vi.mocked(fetch).mockResolvedValue(feed());

    await expect(
      latestNews.invoke({ query: 'unknown topic' }),
    ).rejects.toThrow('No recent news articles found for "unknown topic".');
  });

  it.each([503, 429])('reports HTTP %s from Google News', async (status) => {
    const response = new Response('error page', { status });
    vi.mocked(fetch).mockResolvedValue(response);

    await expect(
      latestNews.invoke({ query: 'technology' }),
    ).rejects.toThrow(
      `Google News RSS returned an HTTP error (${status}).`,
    );

    expect(response.bodyUsed).toBe(false);
  });

  it('rejects RSS responses larger than 1 MiB while streaming', async () => {
    let streamCancelled = false;

    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          new TextEncoder().encode('x'.repeat(1_048_577)),
        );
      },
      cancel() {
        streamCancelled = true;
      },
    });

    vi.mocked(fetch).mockResolvedValue(new Response(body));

    await expect(
      latestNews.invoke({ query: 'technology' }),
    ).rejects.toThrow(
      'Google News RSS response exceeded the 1 MiB size limit.',
    );

    expect(streamCancelled).toBe(true);
  });

  it('rejects responses with a declared Content-Length above 1 MiB', async () => {
    let streamCancelled = false;

    const body = new ReadableStream<Uint8Array>({
      cancel() {
        streamCancelled = true;
      },
    });

    const response = new Response(body, {
      headers: {
        'content-length': '1048577',
      },
    });

    vi.mocked(fetch).mockResolvedValue(response);

    await expect(
      latestNews.invoke({ query: 'technology' }),
    ).rejects.toThrow(
      'Google News RSS response exceeded the 1 MiB size limit.',
    );

    expect(streamCancelled).toBe(true);
  });

  it('preserves cancellation failure as the cause of the size limit error', async () => {
    const cancellationError = new Error('cancel failed');
    const body = new ReadableStream<Uint8Array>({
      cancel() {
        throw cancellationError;
      },
    });
    const response = new Response(body, {
      headers: {
        'content-length': '1048577',
      },
    });
    vi.mocked(fetch).mockResolvedValue(response);

    await expect(
      latestNews.invoke({ query: 'technology' }),
    ).rejects.toMatchObject({
      message: 'Google News RSS response exceeded the 1 MiB size limit.',
      cause: cancellationError,
    });
  });

  it('reports malformed RSS data', async () => {
    vi.mocked(fetch).mockResolvedValue(
      new Response('<html>Not an RSS feed</html>'),
    );

    await expect(
      latestNews.invoke({ query: 'technology' }),
    ).rejects.toThrow('Google News returned an invalid RSS feed.');
  });

  it('reports a network failure', async () => {
    vi.mocked(fetch).mockRejectedValue(new TypeError('fetch failed'));

    await expect(
      latestNews.invoke({ query: 'technology' }),
    ).rejects.toThrow('Could not reach Google News RSS.');
  });

  it('sets a 10-second timeout and reports it clearly', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout');

    vi.mocked(fetch).mockRejectedValue(
      new DOMException('Request timed out', 'TimeoutError'),
    );

    await expect(
      latestNews.invoke({ query: 'technology' }),
    ).rejects.toThrow(
      'Google News RSS request timed out after 10 seconds.',
    );

    expect(timeout).toHaveBeenCalledWith(10_000);
  });

  it.each([
    { query: '  ' },
    { query: 'technology', limit: 0 },
    { query: 'technology', limit: 11 },
  ])('rejects invalid input %j before calling fetch', async (input) => {
    await expect(latestNews.invoke(input)).rejects.toThrow();
    expect(fetch).not.toHaveBeenCalled();
  });
});