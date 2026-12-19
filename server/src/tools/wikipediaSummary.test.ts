import { afterEach, describe, expect, it, vi } from 'vitest';
import wikipediaSummary from './wikipediaSummary.js';

describe('wikipedia_summary tool', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns a short extract and the canonical URL for a valid page', async () => {
    const url = 'https://en.wikipedia.org/wiki/Alan_Turing';
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          title: 'Alan Turing',
          extract: 'English mathematician and computer scientist.',
          content_urls: { desktop: { page: url } },
        }),
        { status: 200 },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await wikipediaSummary.invoke({ topic: 'Alan Turing' });

    expect(JSON.parse(result)).toEqual({
      title: 'Alan Turing',
      extract: 'English mathematician and computer scientist.',
      url,
    });
    expect(fetchMock).toHaveBeenCalledWith(
      'https://en.wikipedia.org/api/rest_v1/page/summary/Alan_Turing',
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  it('reports a missing page', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 404 })));

    await expect(wikipediaSummary.invoke({ topic: 'Missing page' })).rejects.toThrow(
      'No Wikipedia page found for "Missing page".',
    );
  });
});