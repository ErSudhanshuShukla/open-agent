import { tool } from 'langchain';
import { z } from 'zod';
import { combineAbortSignal } from '../utils/toolSignal.js';

const XML_ENTITIES: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&apos;': "'",
};

function decodeXmlEntities(text: string): string {
  return text.replace(/&(amp|lt|gt|quot|apos);/g, (match) => XML_ENTITIES[match]);
}

function cleanText(raw: string): string {
  return decodeXmlEntities(raw).replace(/\s+/g, ' ').trim();
}

function readTag(xml: string, tag: string): string {
  const match = new RegExp(`<${tag}>([\\s\\S]*?)<\\/${tag}>`).exec(xml);
  return match ? cleanText(match[1]) : '';
}

function parseEntry(entryXml: string): string {
  const title = readTag(entryXml, 'title');
  const published = readTag(entryXml, 'published').slice(0, 10);
  const id = readTag(entryXml, 'id');

  const authors = Array.from(
    entryXml.matchAll(/<author>[\s\S]*?<name>([\s\S]*?)<\/name>[\s\S]*?<\/author>/g),
    (match) => cleanText(match[1]),
  ).filter(Boolean);

  const authorList = authors.slice(0, 3).join(', ');
  const etAl = authors.length > 3 ? ' et al.' : '';

  return `${title} by ${authorList}${etAl} (${published}): ${id}`;
}

const arxivSearch = tool(
  async ({ query, maxResults = 3 }, config) => {
    const params = new URLSearchParams({
      search_query: `all:${query}`,
      start: '0',
      max_results: String(maxResults),
    });

    const url = 'https://export.arxiv.org/api/query?' + params.toString();

    const res = await fetch(url, {
      signal: combineAbortSignal(config?.signal, 10_000),
    });

    if (!res.ok) {
      throw new Error(`arXiv API request failed with status ${res.status} ${res.statusText}`);
    }

    const xml = await res.text();
    const rawEntries = xml.split('<entry>').slice(1);

    if (rawEntries.length === 0) {
      return `No arXiv papers found for "${query}".`;
    }

    return rawEntries
      .slice(0, maxResults)
      .map((chunk) => chunk.split('</entry>')[0])
      .map(parseEntry)
      .join('\n');
  },
  {
    name: 'arxiv_search',
    description:
      'Use this tool to search arXiv preprints by a single keyword and retrieve paper titles, first authors, publication dates, and abstract links.',
    schema: z.object({
      query: z
        .string()
        .trim()
        .regex(/^[a-zA-Z0-9]{2,80}$/, 'Query must be a single keyword of 2-80 letters or digits')
        .describe('Single keyword of 2 to 80 letters or digits to search for (e.g. transformer)'),
      maxResults: z
        .number()
        .int()
        .min(1)
        .max(5)
        .optional()
        .describe('Maximum number of papers to return, from 1 to 5, defaulting to 3 (e.g. 3)'),
    }),
  },
);

export default arxivSearch;
