
import { afterEach, describe, expect, it, vi } from 'vitest';
import dictionary from './dictionary.js';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('dictionary lookup tool', () => {
  it('returns a short definition, part of speech and pronunciation', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify([
          {
            word: 'hello',
            phonetic: '/həˈləʊ/',
            meanings: [
              {
                partOfSpeech: 'noun',
                definitions: [
                  { definition: '"Hello!" or an equivalent greeting.' },
                  { definition: 'A second meaning.' },
                  { definition: 'A third meaning that should be left out.' },
                ],
              },
            ],
          },
        ]),
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await dictionary.invoke({ word: ' Hello ' });

    expect(result).toBe(
      'Word: hello\nPart of speech: noun\nPronunciation: /həˈləʊ/\nDefinition: "Hello!" or an equivalent greeting. A second meaning.',
    );
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.dictionaryapi.dev/api/v2/entries/en/hello',
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });


  it('throws a clear error for an unknown word', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(new Response(JSON.stringify({ title: 'No Definitions Found' }), { status: 404 })),
    );

    await expect(dictionary.invoke({ word: 'qwertyzz' })).rejects.toThrow(
      'No definition found for "qwertyzz"',
    );
  });

  it('throws for other HTTP errors', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('error', { status: 500 })));

    await expect(dictionary.invoke({ word: 'hello' })).rejects.toThrow(
      'Dictionary service returned HTTP 500',
    );
  });

  it('throws for a malformed response', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ unexpected: true }))));

    await expect(dictionary.invoke({ word: 'hello' })).rejects.toThrow('Malformed dictionary response');
  });

  it('throws a timeout error after 10 seconds', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new DOMException('Timed out', 'TimeoutError')));

    await expect(dictionary.invoke({ word: 'hello' })).rejects.toThrow(
      'Dictionary request timed out after 10 seconds',
    );
  });

  it('rejects input that is not a word without calling the API', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await expect(dictionary.invoke({ word: '123!' })).rejects.toThrow(
      'Please provide an English word, for example "serendipity".',
    );

    expect(fetchMock).not.toHaveBeenCalled();
  });
});
