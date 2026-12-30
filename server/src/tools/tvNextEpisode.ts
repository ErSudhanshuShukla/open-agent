import { tool } from 'langchain';
import { z } from 'zod';
import { combineAbortSignal, isCallerAbort } from '../utils/toolSignal.js';

const showResponse = z.object({
  name: z.string(),
  status: z.string().nullish(),
  _embedded: z
    .object({
      nextepisode: z
        .object({
          season: z.number(),
          number: z.number().nullish(),
          name: z.string(),
          airstamp: z.iso.datetime({ offset: true }).nullish(),
        })
        .nullish(),
    })
    .nullish(),
});

/** Finds the next scheduled episode of a TV show using TVmaze. */
export default tool(
  async ({ name }, config) => {
    const url = `https://api.tvmaze.com/singlesearch/shows?q=${encodeURIComponent(name)}&embed=nextepisode`;
    const signal = combineAbortSignal(config?.signal, 10_000);
    let body: unknown;

    try {
      const res = await fetch(url, { signal });
      if (res.status === 404) throw new Error(`No TV show found for "${name}".`);
      if (!res.ok) throw new Error(`TV episode lookup failed (HTTP ${res.status}).`);
      body = await res.json();
    } catch (error) {
      if (isCallerAbort(error, config?.signal)) {
        throw error;
      }
      if (signal.aborted || (error instanceof Error && error.name === 'TimeoutError')) {
        throw new Error('TV episode lookup timed out after 10 seconds.', { cause: error });
      }
      if (error instanceof SyntaxError) {
        throw new Error('TVmaze returned invalid JSON.', { cause: error });
      }
      if (error instanceof TypeError) {
        throw new Error('Could not reach TVmaze.', { cause: error });
      }
      throw error;
    }

    const parsed = showResponse.safeParse(body);
    if (!parsed.success) throw new Error('TVmaze returned unexpected data.');

    const show = parsed.data;
    const episode = show._embedded?.nextepisode;
    if (!episode) {
      return `${show.name} has no upcoming episode (status: ${show.status ?? 'Unknown'}).`;
    }

    const number = episode.number == null ? 'special' : `episode ${episode.number}`;
    const airTime = episode.airstamp
      ? `, airs ${new Date(episode.airstamp).toISOString().slice(0, 16).replace('T', ' ')} UTC`
      : ', air time TBD';
    return `${show.name}: season ${episode.season}, ${number}, "${episode.name}"${airTime}.`;
  },
  {
    name: 'tv_next_episode',
    description: 'Find the next episode of a TV show. Use when the user asks when a show airs next.',
    schema: z.object({
      name: z.string().trim().min(1).max(100).describe('TV show name, e.g. Panchayat'),
    }),
  },
);
