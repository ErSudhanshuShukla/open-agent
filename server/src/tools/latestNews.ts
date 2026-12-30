import { tool } from 'langchain';
import { z } from 'zod';
import { combineAbortSignal, isCallerAbort } from '../utils/toolSignal.js';

const GOOGLE_NEWS_RSS_URL = 'https://news.google.com/rss/search';
const MAX_RESULTS = 10;
const MAX_RESPONSE_BYTES = 1_048_576;

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
};

type NewsArticle = {
  title: string;
  url: string;
  source: string;
  publishedAt?: string;
};

class ResponseSizeLimitError extends Error {
  constructor(cause?: unknown) {
    super('Google News RSS response exceeded the 1 MiB size limit.', { cause });
    this.name = 'ResponseSizeLimitError';
  }
}

// Decode XML entities in one pass to avoid double-decoding.
function decodeEntities(value: string): string {
  return value.replace(
    /&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi,
    (entity, reference: string) => {
      if (reference.startsWith('#x') || reference.startsWith('#X')) {
        const codePoint = Number.parseInt(reference.slice(2), 16);

        return Number.isSafeInteger(codePoint) && codePoint <= 0x10ffff
          ? String.fromCodePoint(codePoint)
          : entity;
      }

      if (reference.startsWith('#')) {
        const codePoint = Number(reference.slice(1));

        return Number.isSafeInteger(codePoint) && codePoint <= 0x10ffff
          ? String.fromCodePoint(codePoint)
          : entity;
      }

      return ENTITIES[reference.toLowerCase()] ?? entity;
    },
  );
}

async function readResponseBody(response: Response): Promise<string> {
  const contentLength = response.headers.get('content-length');
  const declaredLength = contentLength === null ? undefined : Number(contentLength);

  if (
    declaredLength !== undefined &&
    Number.isFinite(declaredLength) &&
    declaredLength > MAX_RESPONSE_BYTES
  ) {
    try {
      await response.body?.cancel();
    } catch (error) {
      throw new ResponseSizeLimitError(error);
    }

    throw new ResponseSizeLimitError();
  }

  if (!response.body) return '';

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const chunks: string[] = [];
  let bytesRead = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      bytesRead += value.byteLength;

      if (bytesRead > MAX_RESPONSE_BYTES) {
        try {
          await reader.cancel();
        } catch (error) {
          throw new ResponseSizeLimitError(error);
        }

        throw new ResponseSizeLimitError();
      }

      chunks.push(decoder.decode(value, { stream: true }));
    }

    chunks.push(decoder.decode());
    return chunks.join('');
  } finally {
    reader.releaseLock();
  }
}

function readTag(xml: string, tag: string): string | undefined {
  const match = new RegExp(
    `<${tag}(?:\\s[^>]*)?\\s*>([\\s\\S]*?)</${tag}\\s*>`,
  ).exec(xml);

  if (!match) return undefined;

  const text = match[1].trim();
  const cdata = /^<!\[CDATA\[([\s\S]*?)\]\]>$/.exec(text);

  // Entity references inside CDATA must remain unchanged.
  return cdata ? cdata[1].trim() : decodeEntities(text);
}

function isHttpUrl(value: string | undefined): value is string {
  try {
    const { protocol } = new URL(value ?? '');
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}

function parseFeed(xml: string): NewsArticle[] {
  if (!/<rss[\s>]/.test(xml) || !/<channel[\s>]/.test(xml)) {
    throw new Error('Google News returned an invalid RSS feed.');
  }

  const items = xml.match(/<item(?:\s[^>]*)?>[\s\S]*?<\/item\s*>/g) ?? [];

  return items.flatMap((item): NewsArticle[] => {
    const title = readTag(item, 'title');
    const url = readTag(item, 'link');

    if (!title || !isHttpUrl(url)) return [];

    // Google News provides the publisher homepage in the source URL.
    const rawSourceUrl = /<source[^>]*\surl=["']([^"']+)["']/.exec(item)?.[1];
    const sourceUrl = rawSourceUrl ? decodeEntities(rawSourceUrl) : undefined;
    const source = isHttpUrl(sourceUrl) ? sourceUrl : url;

    return [
      {
        title,
        url,
        source: new URL(source).hostname,
        publishedAt: readTag(item, 'pubDate'),
      },
    ];
  });
}

async function fetchArticles(query: string, limit: number, callerSignal?: AbortSignal): Promise<NewsArticle[]> {
  const searchUrl = new URL(GOOGLE_NEWS_RSS_URL);

  searchUrl.search = new URLSearchParams({
    q: `${query} when:7d`,
    hl: 'en-IN',
    gl: 'IN',
    ceid: 'IN:en',
  }).toString();

  const signal = combineAbortSignal(callerSignal, 10_000);

  let response: Response;

  try {
    response = await fetch(searchUrl, { signal });
  } catch (error) {
    if (isCallerAbort(error, callerSignal)) {
      throw error;
    }

    if (signal.aborted || (error instanceof Error && error.name === 'TimeoutError')) {
      throw new Error('Google News RSS request timed out after 10 seconds.', {
        cause: error,
      });
    }

    throw new Error('Could not reach Google News RSS.', { cause: error });
  }

  if (!response.ok) {
    throw new Error(`Google News RSS returned an HTTP error (${response.status}).`);
  }

  let xml: string;

  try {
    xml = await readResponseBody(response);
  } catch (error) {
    if (isCallerAbort(error, callerSignal)) {
      throw error;
    }

    if (error instanceof ResponseSizeLimitError) throw error;

    if (signal.aborted || (error instanceof Error && error.name === 'TimeoutError')) {
      throw new Error('Google News RSS request timed out after 10 seconds.', {
        cause: error,
      });
    }

    throw new Error('Could not read Google News RSS response.', { cause: error });
  }

  const articles = parseFeed(xml);

  if (articles.length === 0) {
    throw new Error(`No recent news articles found for "${query}".`);
  }

  return articles
    .sort((a, b) => {
      const aDate = Date.parse(a.publishedAt ?? '');
      const bDate = Date.parse(b.publishedAt ?? '');

      const normalizedADate = Number.isNaN(aDate)
        ? Number.NEGATIVE_INFINITY
        : aDate;

      const normalizedBDate = Number.isNaN(bDate)
        ? Number.NEGATIVE_INFINITY
        : bDate;

      if (normalizedADate === normalizedBDate) return 0;

      return normalizedADate > normalizedBDate ? -1 : 1;
    })
    .slice(0, limit);
}

export default tool(
  async ({ query, limit }, config) => JSON.stringify(await fetchArticles(query, limit, config?.signal)),
  {
    name: 'latest_news',
    description:
      'Searches Google News RSS for recent articles about a topic and returns titles, source domains, publication times, and links. Use when the user asks for current news or headlines.',
    schema: z.object({
      query: z
        .string()
        .trim()
        .min(1)
        .max(200)
        .describe('News topic to search for. Example: "latest technology news"'),
      limit: z
        .number()
        .int()
        .min(1)
        .max(MAX_RESULTS)
        .default(5)
        .describe('Maximum number of articles to return, from 1 to 10. Example: 5'),
    }),
  },
);