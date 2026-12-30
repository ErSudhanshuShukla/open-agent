import { tool } from 'langchain';
import { z } from 'zod';
import { combineAbortSignal, isCallerAbort } from '../utils/toolSignal.js';

const inputSchema = z.object({
  tag: z
    .string()
    .min(1)
    .max(30)
    .regex(/^[a-zA-Z0-9]+$/)
    .transform((value) => value.toLowerCase())
    .describe(
      'DEV.to article tag. Use only letters and numbers, without spaces or symbols. Example: javascript',
    ),

  days: z
    .number()
    .int()
    .min(1)
    .max(30)
    .optional()
    .describe('Number of past days to search for popular articles. Example: 7'),

  limit: z
    .number()
    .int()
    .min(1)
    .max(5)
    .optional()
    .describe('Maximum number of articles to return, between 1 and 5. Example: 3'),
});

const responseSchema = z.array(
  z.object({
    title: z.string(),
    user: z.object({
      name: z.string(),
    }),
    reading_time_minutes: z.number(),
    public_reactions_count: z.number(),
    url: z.string(),
  }),
);

export default tool(
  async ({ tag, days, limit }, config) => {
    // Default values
    const finalDays = days ?? 7;
    const finalLimit = limit ?? 3;

    // API fetch logic
    const url = `https://dev.to/api/articles?tag=${tag}&top=${finalDays}&per_page=${finalLimit}`;

    let res: Response;

    try {
      res = await fetch(url, {
        signal: combineAbortSignal(config?.signal, 10_000),
      });
    } catch (error) {
      if (isCallerAbort(error, config?.signal)) {
        throw error;
      }
      if (error instanceof Error && error.name === 'TimeoutError') {
        throw new Error('DEV.to request timed out after 10 seconds.', {
          cause: error,
        });
      }

      throw new Error('Failed to fetch articles from DEV.to. Please try again later.', { cause: error });
    }

    // HTTP response
    if (!res.ok) {
      throw new Error(`DEV.to API Error: ${res.status}`);
    }

    // Convert response into JSON
    const data = await res.json().catch((error: unknown) => {
      if (isCallerAbort(error, config?.signal)) throw error;
      return null;
    });

    // Validate API response using Zod
    const result = responseSchema.safeParse(data);

    if (!result.success) {
      throw new Error('DEV.to API returned an invalid response.');
    }

    // Validated articles
    const articles = result.data;

    if (articles.length === 0) {
      return `No popular DEV articles found for "${tag}" in the last ${finalDays} days.`;
    }

    // Skip articles with invalid URLs and format remaining articles
    const formattedArticles = articles
      .filter((article) => article.url.startsWith('https://dev.to/'))
      .map((article) => ({
        title: article.title.slice(0, 120),
        author: article.user.name,
        readingTime: article.reading_time_minutes,
        positiveReaction: article.public_reactions_count,
        url: article.url,
      }));

    if (formattedArticles.length === 0) {
      return 'No valid DEV.to articles found.';
    }

    // Return one line per article
    return formattedArticles
      .map(
        (article) =>
          `Title: ${article.title} | Author: ${article.author} | Reading time: ${article.readingTime} min | Reactions: ${article.positiveReaction} | Link: ${article.url}`,
      )
      .join('\n');
  },
  {
    name: 'dev_articles',
    description:
      'Use this tool when the user asks what to read about a topic or wants popular DEV.to article recommendations for a specific tag.',
    schema: inputSchema,
  },
);
