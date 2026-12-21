import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import safeJoke from './safeJoke.js';

describe('safe joke tool', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('returns a one-part joke', async () => {
    vi.mocked(fetch).mockResolvedValue(
      Response.json({
        error: false,
        category: 'Programming',
        type: 'single',
        joke: 'Debugging is like being the detective in a crime movie.',
      }),
    );

    await expect(safeJoke.invoke({})).resolves.toBe(
      'Debugging is like being the detective in a crime movie.',
    );
    expect(fetch).toHaveBeenCalledWith(
      'https://v2.jokeapi.dev/joke/Any?safe-mode',
      { signal: expect.any(AbortSignal) },
    );
  });

  it('formats a setup and delivery as separate lines', async () => {
    vi.mocked(fetch).mockResolvedValue(
      Response.json({
        error: false,
        category: 'Programming',
        type: 'twopart',
        setup: 'Why do programmers prefer dark mode?',
        delivery: 'Because light attracts bugs.',
      }),
    );

    await expect(safeJoke.invoke({})).resolves.toBe(
      'Why do programmers prefer dark mode?\nBecause light attracts bugs.',
    );
  });

  it('reports a JokeAPI error response', async () => {
    vi.mocked(fetch).mockResolvedValue(
      Response.json({ error: true, message: 'No suitable joke found' }),
    );

    await expect(safeJoke.invoke({})).rejects.toThrow(
      'JokeAPI returned an error: No suitable joke found',
    );
  });

  it('reports an HTTP error', async () => {
    vi.mocked(fetch).mockResolvedValue(new Response(null, { status: 429 }));

    await expect(safeJoke.invoke({})).rejects.toThrow('HTTP 429');
  });

  it('reports invalid JSON', async () => {
    vi.mocked(fetch).mockResolvedValue(new Response('not JSON'));

    await expect(safeJoke.invoke({})).rejects.toThrow('invalid JSON');
  });

  it('reports an invalid joke shape', async () => {
    vi.mocked(fetch).mockResolvedValue(
      Response.json({ error: false, type: 'twopart', setup: 'Missing delivery' }),
    );

    await expect(safeJoke.invoke({})).rejects.toThrow('invalid joke response');
  });

  it('reports a network failure', async () => {
    vi.mocked(fetch).mockRejectedValue(new TypeError('fetch failed'));

    await expect(safeJoke.invoke({})).rejects.toThrow('Could not reach JokeAPI');
  });

  it('sets a 10-second timeout and reports it clearly', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    vi.mocked(fetch).mockRejectedValue(
      new DOMException('Request timed out', 'TimeoutError'),
    );

    await expect(safeJoke.invoke({})).rejects.toThrow(
      'timed out after 10 seconds',
    );
    expect(timeout).toHaveBeenCalledWith(10_000);
  });
});
