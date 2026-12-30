import { tool } from 'langchain';
import { z } from 'zod';
import { combineAbortSignal } from '../utils/toolSignal.js';

const MAX_EXCERPT_LENGTH = 2000;

const videoId = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9_-]{11}$/, 'Must be an 11-character YouTube video ID');

const responseSchema = z.object({
  status: z.string(),
  data: z.object({
    transcript: z.object({ text: z.string() }),
  }),
});

export default tool(
  async ({ videoId }, config) => {
    const apiKey = process.env.YOUTUBE_TRANSCRIPT_API_KEY?.trim();
    if (!apiKey) throw new Error('Set YOUTUBE_TRANSCRIPT_API_KEY to fetch YouTube transcripts.');

    const res = await fetch('https://www.youtubetranscript.dev/api/v2/transcribe', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      // captions_only makes sure a request never uses paid audio transcription.
      body: JSON.stringify({ video: videoId, mode: 'captions_only' }),
      signal: combineAbortSignal(config?.signal, 10_000),
    });

    if (res.status === 401) throw new Error('The YouTube transcript API key is invalid.');
    if (res.status === 404) throw new Error('No transcript is available for this video.');
    if (!res.ok) throw new Error(`YouTube transcript lookup failed (HTTP ${res.status}).`);

    const result = responseSchema.safeParse(await res.json());
    if (!result.success) throw new Error('Invalid transcript response from the provider.');
    if (result.data.status !== 'completed') throw new Error('No transcript is available for this video.');

    const text = result.data.data.transcript.text.trim();
    if (!text) throw new Error('No transcript is available for this video.');

    return text.length > MAX_EXCERPT_LENGTH ? `${text.slice(0, MAX_EXCERPT_LENGTH)}...` : text;
  },
  {
    name: 'youtube_transcript',
    description: 'Get the transcript text of a public YouTube video when asked what a video says or covers.',
    schema: z.object({
      videoId: videoId.describe('11-character YouTube video ID, e.g. dQw4w9WgXcQ'),
    }),
  },
);
