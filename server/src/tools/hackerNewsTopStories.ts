import { tool } from 'langchain';
import { z } from 'zod';
import { combineAbortSignal, isCallerAbort } from '../utils/toolSignal.js';

const HN_BASE_URL = 'https://hacker-news.firebaseio.com/v0';
const DEFAULT_LIMIT = 5;
const MAX_LIMIT = 10;
const MAX_ITEM_REQUESTS = 15;

interface HackerNewsItem {
  id: number;
  title?: string;
  score?: number;
  url?: string;
  deleted?: boolean;
  dead?: boolean;
}

interface ValidHackerNewsStory extends HackerNewsItem {
  title: string;
}

interface HackerNewsTopStoriesInput {
  limit?: number;
}

const topStoriesSchema: z.ZodType<number[]> = z.array(z.number().int().positive());

const itemSchema: z.ZodType<HackerNewsItem | null> = z
  .object({
    id: z.number().int().positive(),
    title: z.string().optional(),
    score: z.number().optional(),
    url: z.string().optional(),
    deleted: z.boolean().optional(),
    dead: z.boolean().optional(),
  })
  .nullable();

async function fetchWithTimeout(url: string, callerSignal?: AbortSignal): Promise<Response> {
  try {
    return await fetch(url, { signal: combineAbortSignal(callerSignal, 10_000) });
  } catch (error: unknown) {
    if (isCallerAbort(error, callerSignal)) {
      throw error;
    }
    if (error instanceof Error && error.name === 'TimeoutError') {
      throw new Error('Hacker News request timed out after 10 seconds.', { cause: error });
    }
    throw error;
  }
}

function isValidStory(item: HackerNewsItem | null): item is ValidHackerNewsStory {
  return item !== null && !item.deleted && !item.dead && Boolean(item.title?.trim());
}

export default tool(
  async ({ limit = DEFAULT_LIMIT }: HackerNewsTopStoriesInput, config): Promise<string> => {
    const callerSignal = config?.signal;
    const idsRes: Response = await fetchWithTimeout(`${HN_BASE_URL}/topstories.json`, callerSignal);
    if (!idsRes.ok) {
      throw new Error(`Hacker News service returned HTTP ${idsRes.status}.`);
    }

    const rawIds: unknown = await idsRes.json().catch((error: unknown) => {
      if (isCallerAbort(error, callerSignal)) throw error;
      return null;
    });
    const parsedIds = topStoriesSchema.safeParse(rawIds);
    if (!parsedIds.success) {
      throw new Error('Malformed Hacker News top stories response.');
    }

    const candidateIds: number[] = parsedIds.data.slice(
      0,
      Math.min(limit + 3, MAX_ITEM_REQUESTS),
    );
    if (candidateIds.length === 0) {
      throw new Error('No Hacker News top stories found.');
    }

    callerSignal?.throwIfAborted();

    const rawItems: Array<HackerNewsItem | null> = await Promise.all(
      candidateIds.map(async (id: number): Promise<HackerNewsItem | null> => {
        const itemRes: Response = await fetchWithTimeout(`${HN_BASE_URL}/item/${id}.json`, callerSignal);
        if (!itemRes.ok) {
          throw new Error(`Hacker News item request returned HTTP ${itemRes.status}.`);
        }

        const rawItem: unknown = await itemRes.json().catch((error: unknown) => {
          if (isCallerAbort(error, callerSignal)) throw error;
          return null;
        });
        const parsedItem = itemSchema.safeParse(rawItem);
        if (!parsedItem.success) {
          throw new Error('Malformed Hacker News item response.');
        }

        return parsedItem.data;
      }),
    );

    const stories: ValidHackerNewsStory[] = rawItems.filter(isValidStory).slice(0, limit);
    if (stories.length === 0) {
      throw new Error('No valid Hacker News top stories available.');
    }

    return stories
      .map((story: ValidHackerNewsStory, index: number): string => {
        const storyUrl: string =
          story.url ?? `https://news.ycombinator.com/item?id=${story.id}`;
        const score: number = story.score ?? 0;
        return `${index + 1}. ${story.title} (score: ${score}) - ${storyUrl}`;
      })
      .join('\n');
  },
  {
    name: 'hacker_news_top_stories',
    description:
      'Fetches a small list of current Hacker News top stories with their titles, scores, and URLs. Use when the user asks about current developer or tech community news on Hacker News.',
    schema: z.object({
      limit: z
        .number()
        .int()
        .min(1)
        .max(MAX_LIMIT)
        .optional()
        .describe('Number of top stories to return (1 to 10, defaults to 5, e.g. 5).'),
    }),
  },
);
