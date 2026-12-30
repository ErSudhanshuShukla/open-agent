import { tool } from 'langchain';
import { z } from 'zod';
import { combineAbortSignal, isCallerAbort } from '../utils/toolSignal.js';

// The parts of the Free Dictionary API reply that this tool uses.
const responseSchema = z.array(
  z.object({
    word: z.string(),
    phonetic: z.string().optional(),
    phonetics: z.array(z.object({ text: z.string().optional() })).optional(),
    meanings: z.array(
      z.object({
        partOfSpeech: z.string(),
        definitions: z.array(z.object({ definition: z.string() })),
      }),
    ),
  }),
);

export default tool(
  async ({ word }, config) => {
    const cleanWord = word.trim().toLowerCase();

    // Letters, spaces, hyphens and apostrophes only (e.g. "ice-cream", "don't").
    if (!/^[a-z' -]+$/.test(cleanWord)) {
      throw new Error('Please provide an English word, for example "serendipity".');
    }

    const url = `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(cleanWord)}`;

    let res: Response;
    try {
      res = await fetch(url, { signal: combineAbortSignal(config?.signal, 10_000) });
    } catch (error) {
      if (isCallerAbort(error, config?.signal)) throw error;
      if (error instanceof Error && error.name === 'TimeoutError') {
        throw new Error('Dictionary request timed out after 10 seconds.', { cause: error });
      }
      throw error;
    }

    // The API answers 404 when it doesn't know the word.
    if (res.status === 404) throw new Error(`No definition found for "${cleanWord}".`);
    if (!res.ok) throw new Error(`Dictionary service returned HTTP ${res.status}.`);

    // If the body isn't valid JSON, use null so the check below reports it as malformed.
    const rawJson = await res.json().catch((error: unknown) => {
      if (isCallerAbort(error, config?.signal)) throw error;
      return null;
    });
    const result = responseSchema.safeParse(rawJson);
    if (!result.success) throw new Error('Malformed dictionary response.');

    const entry = result.data[0];
    const meaning = entry?.meanings[0];
    if (!entry || !meaning) throw new Error(`No definition found for "${cleanWord}".`);

    // Keep the answer short: at most 2 definitions.
    const definitions = meaning.definitions.slice(0, 2).map((item) => item.definition);

    // Some words (like "hello") have no `phonetic`, only a `phonetics` list.
    const pronunciation = entry.phonetic ?? entry.phonetics?.find((item) => item.text)?.text;

    const lines = [`Word: ${entry.word}`, `Part of speech: ${meaning.partOfSpeech}`];
    if (pronunciation) lines.push(`Pronunciation: ${pronunciation}`);
    lines.push(`Definition: ${definitions.join(' ')}`);
    return lines.join('\n');
  },
  {
    name: 'dictionary_lookup',
    description:
      'Looks up an English word and returns its part of speech, pronunciation and a short definition. Use when the user asks what a word means or how it is pronounced.',
    schema: z.object({
      word: z.string().describe('The English word to define. Example: "serendipity"'),
    }),
  },
);
