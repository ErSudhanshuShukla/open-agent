import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import relatedWords from './relatedWords.js';

describe('related words tool', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it.each([
    { relation: 'rhymes', parameter: 'rel_rhy', label: 'Rhymes' },
    { relation: 'synonyms', parameter: 'rel_syn', label: 'Synonyms' },
    { relation: 'similar', parameter: 'ml', label: 'Similar words' },
  ] as const)('uses the Datamuse parameter for $relation', async ({ relation, parameter, label }) => {
    vi.mocked(fetch).mockResolvedValue(Response.json([{ word: 'bright', score: 100 }]));

    const result = await relatedWords.invoke({ word: '  happy  ', relation });

    expect(result).toBe(`${label} for "happy": bright`);
    const [requestUrl, options] = vi.mocked(fetch).mock.calls[0]!;
    const url = new URL(String(requestUrl));
    expect(url.origin + url.pathname).toBe('https://api.datamuse.com/words');
    expect(url.searchParams.get(parameter)).toBe('happy');
    expect(url.searchParams.get('max')).toBe('10');
    expect(options).toEqual({ signal: expect.any(AbortSignal) });
  });

  it('returns a clear message when no matches are found', async () => {
    vi.mocked(fetch).mockResolvedValue(Response.json([]));

    await expect(relatedWords.invoke({ word: 'xyz', relation: 'synonyms' })).resolves.toBe(
      'No synonyms found for "xyz".',
    );
  });

  it.each(['', '  ', 'word123', 'word!'])('rejects invalid word "%s" before calling fetch', async (word) => {
    await expect(relatedWords.invoke({ word, relation: 'rhymes' })).rejects.toThrow();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('reports an HTTP error', async () => {
    vi.mocked(fetch).mockResolvedValue(new Response(null, { status: 503 }));

    await expect(relatedWords.invoke({ word: 'cat', relation: 'rhymes' })).rejects.toThrow('HTTP error (503)');
  });
});
