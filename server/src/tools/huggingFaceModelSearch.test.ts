import { afterEach, describe, expect, it, vi } from 'vitest';
import huggingFaceModelSearch from './huggingFaceModelSearch.js';

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Pretends to be Hugging Face, so the test never touches the internet. */
function mockFetch(body: unknown, status = 200) {
  const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status }));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

describe('huggingface_model_search tool', () => {
  it('returns the top models for a task', async () => {
    const fetchMock = mockFetch([
      { id: 'facebook/bart-large-cnn', downloads: 1017272, likes: 1655, pipeline_tag: 'summarization' },
    ]);

    const result = await huggingFaceModelSearch.invoke({ task: 'summarization' });

    expect(result).toBe(
      '1. facebook/bart-large-cnn (summarization): 1017272 downloads, 1655 likes, https://huggingface.co/facebook/bart-large-cnn',
    );
    expect(fetchMock).toHaveBeenCalledWith(
      'https://huggingface.co/api/models?pipeline_tag=summarization&sort=downloads&direction=-1&limit=5',
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  it('sends the search word to the API', async () => {
    const fetchMock = mockFetch([]);

    await huggingFaceModelSearch.invoke({ search: 'hindi' });

    expect(fetchMock.mock.calls[0][0]).toContain('search=hindi');
  });

  it('says so when nothing matches', async () => {
    mockFetch([]);

    await expect(huggingFaceModelSearch.invoke({ search: 'zzzz' })).resolves.toBe(
      'No models found on Hugging Face for that search.',
    );
  });

  it('throws when neither search nor task is given', async () => {
    const fetchMock = mockFetch([]);

    await expect(huggingFaceModelSearch.invoke({})).rejects.toThrow('Give a search word, a task, or both');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('throws when Hugging Face returns an error', async () => {
    mockFetch({ error: 'down' }, 500);

    await expect(huggingFaceModelSearch.invoke({ search: 'llama' })).rejects.toThrow(
      'Hugging Face returned HTTP 500',
    );
  });

  it('throws when the response has an unexpected shape', async () => {
    mockFetch({ not: 'a list' });

    await expect(huggingFaceModelSearch.invoke({ search: 'llama' })).rejects.toThrow(
      'Unexpected response from Hugging Face',
    );
  });

  it('supports searching by text-to-speech task alone', async () => {
    const fetchMock = mockFetch([
      { id: 'microsoft/speecht5_tts', downloads: 500000, likes: 900, pipeline_tag: 'text-to-speech' },
    ]);

    const result = await huggingFaceModelSearch.invoke({ task: 'text-to-speech' });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const params = new URL(fetchMock.mock.calls[0][0] as string).searchParams;
    expect(params.get('pipeline_tag')).toBe('text-to-speech');
    expect(params.has('search')).toBe(false);
    expect(result).toContain('microsoft/speecht5_tts');
    expect(result).toContain('text-to-speech');
  });

  it('supports combining search text with the text-to-speech task', async () => {
    const fetchMock = mockFetch([
      { id: 'coqui/XTTS-v2', downloads: 750000, likes: 1200, pipeline_tag: 'text-to-speech' },
    ]);

    const result = await huggingFaceModelSearch.invoke({ search: 'tts', task: 'text-to-speech' });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const params = new URL(fetchMock.mock.calls[0][0] as string).searchParams;
    expect(params.get('search')).toBe('tts');
    expect(params.get('pipeline_tag')).toBe('text-to-speech');
    expect(result).toContain('coqui/XTTS-v2');
    expect(result).toContain('text-to-speech');
  });

  it('still rejects unsupported tasks before calling fetch', async () => {
    const fetchMock = mockFetch([]);

    await expect(
      huggingFaceModelSearch.invoke({ task: 'not-a-real-task' as never }),
    ).rejects.toThrow(/schema/i);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
