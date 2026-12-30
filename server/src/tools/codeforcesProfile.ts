import { tool } from 'langchain';
import { z } from 'zod';
import { combineAbortSignal, isCallerAbort } from '../utils/toolSignal.js';

const handleSchema = z
  .string()
  .trim()
  .min(3)
  .max(24)
  .regex(/^[A-Za-z0-9_.-]+$/, 'Invalid Codeforces handle');

const responseSchema = z.object({
  status: z.enum(['OK', 'FAILED']),
  comment: z.string().optional(),
  result: z
    .array(
      z.object({
        handle: z.string(),
        rating: z.number().optional(),
        rank: z.string().optional(),
        maxRating: z.number().optional(),
        maxRank: z.string().optional(),
      }),
    )
    .optional(),
});

export default tool(
  async ({ handle }, config) => {
    const parsedHandle = handleSchema.safeParse(handle);

    if (!parsedHandle.success) {
      throw new Error('Invalid Codeforces handle');
    }

    const normalizedHandle = parsedHandle.data;
    const signal = combineAbortSignal(config?.signal, 10_000);

    try {
      const response = await fetch(
        `https://codeforces.com/api/user.info?handles=${encodeURIComponent(normalizedHandle)}`,
        { signal },
      );

      const body: unknown = await response.json();
      const parsedResponse = responseSchema.safeParse(body);

      if (!parsedResponse.success) {
        throw new Error('Codeforces returned unexpected data.');
      }

      if (
        response.status === 400 &&
        parsedResponse.data.status === 'FAILED' &&
        parsedResponse.data.comment?.toLowerCase().includes('not found')
      ) {
        throw new Error(`No Codeforces user found for "${normalizedHandle}".`);
      }

      if (!response.ok) {
        throw new Error(`Codeforces API request failed with HTTP ${response.status}.`);
      }

      if (
        parsedResponse.data.status !== 'OK' ||
        !parsedResponse.data.result ||
        parsedResponse.data.result.length === 0
      ) {
        throw new Error('Codeforces returned unexpected data.');
      }

      const user = parsedResponse.data.result[0];

      if (
        user.rating === undefined ||
        user.rank === undefined ||
        user.maxRating === undefined ||
        user.maxRank === undefined
      ) {
        return `${user.handle} has no contest rating yet.`;
      }

      return JSON.stringify({
        handle: user.handle,
        rating: user.rating,
        rank: user.rank,
        bestRating: user.maxRating,
        bestRank: user.maxRank,
        profileLink: `https://codeforces.com/profile/${encodeURIComponent(user.handle)}`,
      });
    } catch (error) {
      if (isCallerAbort(error, config?.signal)) {
        throw error;
      }
      if (signal.aborted || (error instanceof Error && error.name === 'TimeoutError')) {
        throw new Error('Codeforces request timed out after 10 seconds.', { cause: error });
      }

      if (error instanceof SyntaxError) {
        throw new Error('Codeforces returned invalid JSON.', { cause: error });
      }

      if (error instanceof TypeError) {
        throw new Error('Could not reach the Codeforces API.', { cause: error });
      }

      throw error;
    }
  },
  {
    name: 'codeforces_profile',
    description:
      'Looks up a Codeforces user current rating, rank, best rating and best rank. Use when a user asks about a Codeforces profile or rating.',
    schema: z.object({
      handle: z
        .string()
        .trim()
        .describe('The Codeforces handle to look up, for example tourist'),
    }),
  },
);
