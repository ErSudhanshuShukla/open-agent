import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import youtubeTranscript from './youtubeTranscript.js';

describe('youtube transcript tool', () => {
  const input = { videoId: 'dQw4w9WgXcQ' };
  const completed = (text: string) => ({ status: 'completed', data: { transcript: { text } } });

  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
    vi.stubEnv('YOUTUBE_TRANSCRIPT_API_KEY', 'test-key');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('requests captions only and returns the transcript text', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    vi.mocked(fetch).mockResolvedValue(Response.json(completed('Hello world')));

    const result = await youtubeTranscript.invoke(input);

    expect(result).toBe('Hello world');
    expect(fetch).toHaveBeenCalledWith('https://www.youtubetranscript.dev/api/v2/transcribe', {
      method: 'POST',
      headers: { Authorization: 'Bearer test-key', 'Content-Type': 'application/json' },
      body: JSON.stringify({ video: 'dQw4w9WgXcQ', mode: 'captions_only' }),
      signal: expect.any(AbortSignal),
    });
    expect(timeout).toHaveBeenCalledWith(10_000);
  });

  it('shortens a long transcript', async () => {
    vi.mocked(fetch).mockResolvedValue(Response.json(completed('a'.repeat(3000))));

    const result = await youtubeTranscript.invoke(input);

    expect(result).toBe(`${'a'.repeat(2000)}...`);
  });

  it.each([undefined, '  '])('reports a missing or blank API key (%s) before fetching', async (key) => {
    vi.stubEnv('YOUTUBE_TRANSCRIPT_API_KEY', key);

    await expect(youtubeTranscript.invoke(input)).rejects.toThrow('YOUTUBE_TRANSCRIPT_API_KEY');
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each(['short', 'dQw4w9WgXcQ1', 'dQw4w9WgXc!'])(
    'rejects invalid video ID %s before fetching',
    async (id) => {
      await expect(youtubeTranscript.invoke({ videoId: id })).rejects.toThrow();
      expect(fetch).not.toHaveBeenCalled();
    },
  );

  it('reports an invalid API key', async () => {
    vi.mocked(fetch).mockResolvedValue(new Response(null, { status: 401 }));

    await expect(youtubeTranscript.invoke(input)).rejects.toThrow('API key is invalid');
  });

  it('reports a video without a transcript', async () => {
    vi.mocked(fetch).mockResolvedValue(new Response(null, { status: 404 }));

    await expect(youtubeTranscript.invoke(input)).rejects.toThrow('No transcript is available');
  });

  it('reports other provider HTTP errors', async () => {
    vi.mocked(fetch).mockResolvedValue(new Response(null, { status: 500 }));

    await expect(youtubeTranscript.invoke(input)).rejects.toThrow('HTTP 500');
  });

  it('reports an invalid provider response', async () => {
    vi.mocked(fetch).mockResolvedValue(Response.json({ unexpected: true }));

    await expect(youtubeTranscript.invoke(input)).rejects.toThrow('Invalid transcript response');
  });

  it('reports a transcript that is not completed', async () => {
    vi.mocked(fetch).mockResolvedValue(Response.json({ ...completed('text'), status: 'processing' }));

    await expect(youtubeTranscript.invoke(input)).rejects.toThrow('No transcript is available');
  });

  it('reports a request timeout', async () => {
    vi.mocked(fetch).mockRejectedValue(new DOMException('The operation timed out.', 'TimeoutError'));

    await expect(youtubeTranscript.invoke(input)).rejects.toThrow('timed out');
  });
});