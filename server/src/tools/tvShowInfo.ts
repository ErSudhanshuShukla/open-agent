import { tool } from "langchain";
import { z } from "zod";
import { combineAbortSignal, isCallerAbort } from '../utils/toolSignal.js';

const BASE_TVMAZE_URL = 'https://api.tvmaze.com/singlesearch/shows';
const FETCH_TIMEOUT = 10_000;
const MAX_SUMMARY_LENGTH = 300;

const tvShowResponseSchema = z.object({
  name: z.string(),
  premiered: z.string().nullable().optional(),
  status: z.string().nullable().optional(),
  genres: z.array(z.string()).nullable().optional(),
  rating: z
    .object({
      average: z.number().nullable().optional(),
    })
    .nullable()
    .optional(),
  network: z
    .object({
      name: z.string().nullable().optional(),
    })
    .nullable()
    .optional(),
  webChannel: z
    .object({
      name: z.string().nullable().optional(),
    })
    .nullable()
    .optional(),
  summary: z.string().nullable().optional(),
});

function cleanSummary(summary: string): string {
  const plainText = summary
    .replace(/<[^>]*>/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (plainText.length <= MAX_SUMMARY_LENGTH) {
    return plainText;
  }

  const truncated = plainText.slice(0, MAX_SUMMARY_LENGTH - 3);
  const lastSpace = truncated.lastIndexOf(' ');
  const safeCut = lastSpace > 0 ? truncated.slice(0, lastSpace) : truncated;

  return `${safeCut.trimEnd()}...`;
}

export default tool(
    async ({ name }, config) => {
        const trimmedName = name.trim();
        const url = `${BASE_TVMAZE_URL}?q=${encodeURIComponent(trimmedName)}`;

        let response: Response;

        try {
            response = await fetch(url,{
                signal : combineAbortSignal(config?.signal, FETCH_TIMEOUT)
            });
        } catch (error) {
            if (isCallerAbort(error, config?.signal)) {
              throw error;
            }
            if (error instanceof Error && error.name === 'TimeoutError') {
              throw new Error('TV show lookup timed out after 10 seconds.');
            }

            throw new Error('Unable to connect to the TVMaze service.');
        }

        if (response.status === 404) {
          throw new Error(`No TV show found for "${trimmedName}".`);
        }

        if (!response.ok) {
          throw new Error(`TVMaze service returned an HTTP error (${response.status}).`);
        }

        let rawData: unknown;

        try {
          rawData = await response.json();
        } catch (error) {
          if (isCallerAbort(error, config?.signal)) {
            throw error;
          }
          throw new Error('TVMaze service returned an invalid JSON response.');
        }

        const parsed = tvShowResponseSchema.safeParse(rawData);

        if (!parsed.success) {
          throw new Error('TVMaze service returned an unexpected response format.');
        }

        const show = parsed.data;
        const lines: string[] = [`Name: ${show.name}`];

        if (show.premiered) {
          lines.push(`Premiered: ${show.premiered}`);
        }

        if (show.status) {
          lines.push(`Status: ${show.status}`);
        }

        if (show.genres && show.genres.length > 0) {
          lines.push(`Genres: ${show.genres.join(', ')}`);
        }

        const networkName = show.network?.name ?? show.webChannel?.name;
        if (networkName) {
          lines.push(`Network: ${networkName}`);
        }

        if (typeof show.rating?.average === 'number') {
          lines.push(`Rating: ${show.rating.average}/10`);
        }

        if (show.summary) {
          const cleaned = cleanSummary(show.summary);
          if (cleaned) {
            lines.push(`Summary: ${cleaned}`);
          }
        }

        return lines.join('\n');
    } ,{
    name : 'tv_show_info',
    description : 'Gets basic information about a TV show including its premiere date, status, genres, network, rating, and a short summary. Use this tool when users ask about a TV show.',
    schema : z.object({
        name: z.string().trim().min(1 ,'TV show cannot be empty').max(100, 'TV show name is too long.').describe('TV show name to look up, e.g. Panchayat')
    })
})