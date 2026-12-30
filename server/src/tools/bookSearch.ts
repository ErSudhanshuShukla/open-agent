import { tool } from 'langchain';
import { z } from 'zod';
import { combineAbortSignal, isCallerAbort } from '../utils/toolSignal.js';

interface OpenLibraryOutput {
  author_name?: string[];
  first_publish_year?: number;
  key: string;
  title: string;
}

export default tool(
  async ({ query }, config): Promise<string | never> => {
    try {
      const params = new URLSearchParams();
      params.set('q', query);
      params.set('limit', '5');
      params.set('fields', 'key,title,author_name,first_publish_year');

      const response = await fetch(`https://openlibrary.org/search.json?${params.toString()}`, {
        signal: combineAbortSignal(config?.signal, 10_000),
      });

      if (!response.ok) {
        throw new Error('OpenLibrary API request failed');
      }

      let data: unknown;
      try {
        data = await response.json();
      } catch (error) {
        if (isCallerAbort(error, config?.signal)) throw error;
        throw new Error(`openLibrary Api returned invalid json`);
      }

      const isValidData = (docs: unknown) => {
        return (
          docs &&
          typeof docs === 'object' &&
          'key' in docs &&
          typeof docs.key === 'string' &&
          'title' in docs &&
          typeof docs.title === 'string' &&
          ('author_name' in docs
            ? Array.isArray(docs.author_name) &&
              docs.author_name.every((v: unknown) => {
                return typeof v === 'string';
              })
            : true) &&
          ('first_publish_year' in docs ? typeof docs.first_publish_year === 'number' : true)
        );
      };

      if (typeof data === 'object' && data !== null) {
        if (!('docs' in data) || !Array.isArray(data.docs)) {
          throw new Error(`OpenLibrary API request failed`);
        }
      } else {
        throw new Error(`OpenLibrary API request failed`);
      }

      let docs: OpenLibraryOutput[] = [];
    
      {
        const docsData = data.docs.filter((docs) => isValidData(docs));

        if (docsData.length > 0) {
          docs = docsData as OpenLibraryOutput[];
        }

        if (data.docs.length > 0 && docsData.length === 0) {
          throw new Error('OpenLibrary API request failed');
        }
      }
      if (docs.length === 0) {
        return `No books found for "${query}"`;
      }

      const fiveDocs = docs.slice(0, 5);

      return `${fiveDocs
        .map((doc) => {
          const author = doc.author_name?.join(', ') || 'Unknown author';
          const year = doc.first_publish_year ?? 'Unknown year';
          const link = `https://openlibrary.org${doc.key}`;

          return `${doc.title} by ${author} (${year}): ${link}`;
        })
        .join('\n')}`;
    } catch (error) {
      if (isCallerAbort(error, config?.signal)) {
        throw error;
      }

      if (error && typeof error === 'object' && 'name' in error && error.name === 'TimeoutError') {
        throw new Error(`Error: openLibrary Api request timed out`);
      }

      if (error instanceof TypeError) {
        throw new Error(`Error: openLibrary Api request failed due to a network error`);
      }

      if (error instanceof Error) {
        throw error;
      }
      throw new Error(`openLibrary Api request failed due to an unknown error`);
    }
  },

  {
    name: 'book_search',
    description:
      'Searches Open Library for up to 5 books and returns their titles, authors, publication years, and URLs; use when users ask about books, book authors or an authors other works.',
    schema: z.object({
      query: z
        .string()
        .trim()
        .min(1)
        .max(100)
        .describe('The book title or author name to search for, e.g. The White Tiger'),
    }),
  },
);
