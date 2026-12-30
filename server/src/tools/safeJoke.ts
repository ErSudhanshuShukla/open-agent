import { tool } from 'langchain';
import { z } from 'zod';
import { combineAbortSignal, isCallerAbort } from '../utils/toolSignal.js';

const jokeResponse = z.discriminatedUnion('type', [
  z.object({
    error: z.literal(false),
    type: z.literal('single'),
    joke: z.string().trim().min(1),
  }),
  z.object({
    error: z.literal(false),
    type: z.literal('twopart'),
    setup: z.string().trim().min(1),
    delivery: z.string().trim().min(1),
  }),
]);

const providerError = z.object({
  error: z.literal(true),
  message: z.string().trim().min(1).optional(),
});

/** Fetches a keyless safe joke and formats it for the assistant. */
export default tool(
  async (_input, config) => {
    try {
      const response = await fetch('https://v2.jokeapi.dev/joke/Any?safe-mode', {
        signal: combineAbortSignal(config?.signal, 10_000),
      });

      if (!response.ok) {
        throw new Error(`JokeAPI request failed (HTTP ${response.status})`);
      }

      let data: unknown;
      try {
        data = await response.json();
      } catch (error) {
        if (error instanceof SyntaxError) {
          throw new Error('JokeAPI returned invalid JSON');
        }
        throw error;
      }

      const failure = providerError.safeParse(data);
      if (failure.success) {
        throw new Error(
          failure.data.message
            ? `JokeAPI returned an error: ${failure.data.message}`
            : 'JokeAPI returned an error',
        );
      }

      const joke = jokeResponse.safeParse(data);
      if (!joke.success) {
        throw new Error('JokeAPI returned an invalid joke response');
      }

      if (joke.data.type === 'single') return joke.data.joke;
      return `${joke.data.setup}\n${joke.data.delivery}`;
    } catch (error) {
      if (isCallerAbort(error, config?.signal)) {
        throw error;
      }
      if (error instanceof Error) {
        if (error.name === 'TimeoutError') {
          throw new Error('JokeAPI request timed out after 10 seconds');
        }
        if (error instanceof TypeError) {
          throw new Error('Could not reach JokeAPI');
        }
        throw error;
      }
      throw new Error('Could not fetch a joke from JokeAPI');
    }
  },
  {
    name: 'safe_joke',
    description: 'Fetches one family-safe joke from JokeAPI when the user explicitly asks for a joke.',
    schema: z.object({}),
  },
);
