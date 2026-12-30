import { tool } from 'langchain';
import { z } from 'zod';
import { combineAbortSignal, isCallerAbort } from '../utils/toolSignal.js';

const SUMMARY_URL = 'https://en.wikipedia.org/api/rest_v1/page/summary/';
const TIMEOUT_MS = 10_000;
const MAX_EXTRACT_LENGTH = 1_000;

interface WikipediaSummaryResponse {
  title?: string;
  extract?: string;
  content_urls?: { desktop?: { page?: string } };
}


export default tool(
  async ({ topic }, config) => {
    const title = encodeURIComponent(topic.trim().replace(/\s+/g, '_'));
    let response: Response;
    let data: WikipediaSummaryResponse;

    try {
      response = await fetch(`${SUMMARY_URL}${title}`, {
        headers: { Accept: 'application/json', 'User-Agent': 'open-agent-server/1.0' },
        signal: combineAbortSignal(config?.signal, TIMEOUT_MS),
      });

      if (response.status === 404) {
        throw new Error(`No Wikipedia page found for "${topic}".`);
      }
      if (!response.ok) {
        throw new Error(`Wikipedia request failed with status ${response.status}.`);
      }

      data = (await response.json()) as WikipediaSummaryResponse;
    } catch (error) {
      if (isCallerAbort(error, config?.signal)) {
        throw error;
      }
      if (error instanceof Error && error.name === 'TimeoutError') {
        throw new Error('Wikipedia request timed out after 10 seconds.');
      }
      throw error;
    }

    const url = data.content_urls?.desktop?.page;
    if (!data.extract || !url) {
      throw new Error(`Wikipedia returned an incomplete summary for "${topic}".`);
    }

    const extract =
      data.extract.length > MAX_EXTRACT_LENGTH
        ? `${data.extract.slice(0, MAX_EXTRACT_LENGTH)}...`
        : data.extract;

    return JSON.stringify({ title: data.title ?? topic, extract, url });
  },
  {
    name: 'wikipedia_summary',
    description:
      'Gets a concise Wikipedia summary and article URL for a topic; use it for factual questions about people, places, things or concepts.',
    schema: z.object({
      topic: z.string().trim().min(1).describe('Topic or article title to look up, e.g. Alan Turing'),
    }),
  },
);