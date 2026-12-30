import { tool } from 'langchain';
import { z } from 'zod';
import { combineAbortSignal, isCallerAbort } from '../utils/toolSignal.js';

const DATAMUSE_URL = 'https://api.datamuse.com/words';
const FETCH_TIMEOUT = 10_000;

const relationParameters = {
  rhymes: 'rel_rhy',
  synonyms: 'rel_syn',
  similar: 'ml',
} as const;

const relationLabels = {
  rhymes: 'Rhymes',
  synonyms: 'Synonyms',
  similar: 'Similar words',
} as const;

interface DatamuseResult {
  word: string;
}

/** Finds rhymes, synonyms, or related words for writing help. */
export default tool(
  async ({ word, relation }, config) => {
    const url = new URL(DATAMUSE_URL);
    url.search = new URLSearchParams({
      [relationParameters[relation]]: word,
      max: '10',
    }).toString();

    let response: Response;

    try {
      response = await fetch(url.toString(), {
        signal: combineAbortSignal(config?.signal, FETCH_TIMEOUT),
      });
    } catch (error) {
      if (isCallerAbort(error, config?.signal)) {
        throw error;
      }

      if (error instanceof Error && error.name === 'TimeoutError') {
        throw new Error('Datamuse request timed out after 10 seconds.');
      }

      throw new Error('Unable to connect to Datamuse.');
    }

    if (!response.ok) {
      throw new Error(`Datamuse returned an HTTP error (${response.status}).`);
    }

    let results: DatamuseResult[];

    try {
      results = (await response.json()) as DatamuseResult[];
    } catch (error) {
      if (isCallerAbort(error, config?.signal)) {
        throw error;
      }
      throw new Error('Datamuse returned an invalid response.');
    }

    if (
      !Array.isArray(results) ||
      results.some((result) => typeof result !== 'object' || result === null || typeof result.word !== 'string')
    ) {
      throw new Error('Datamuse returned an invalid response.');
    }

    const matches = results.slice(0, 10).map((result) => result.word);
    const label = relationLabels[relation];

    if (matches.length === 0) {
      return `No ${label.toLowerCase()} found for "${word}".`;
    }

    return `${label} for "${word}": ${matches.join(', ')}`;
  },
  {
    name: 'related_words',
    description:
      'Finds rhymes, synonyms, or related words for a given word. Use it when users need word suggestions for writing.',
    schema: z.object({
      word: z
        .string()
        .trim()
        .min(1, 'Word cannot be empty.')
        .max(50, 'Word cannot be longer than 50 characters.')
        .regex(/^[A-Za-z '-]+$/, 'Word can contain only letters, spaces, apostrophes, or hyphens.')
        .describe('Word to find related terms for, e.g. happy'),
      relation: z
        .enum(['rhymes', 'synonyms', 'similar'])
        .describe('Type of word relation to search for, e.g. rhymes'),
    }),
  },
);
