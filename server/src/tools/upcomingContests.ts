import { tool } from 'langchain';
import { z } from 'zod';
import { combineAbortSignal, isCallerAbort } from '../utils/toolSignal.js';

const MAX_TIMESTAMP_SECONDS = 8_640_000_000_000;

const contestSchema = z.object({
  id: z.number().int().positive(),
  name: z.string().trim().min(1),
  phase: z.string().min(1),
  startTimeSeconds: z.number().int().min(0).max(MAX_TIMESTAMP_SECONDS),
  durationSeconds: z.number().int().min(0),
});

const phaseSchema = z.object({
  phase: z.string().min(1),
});

const responseSchema = z.object({
  status: z.literal('OK'),
  result: z.array(z.unknown()),
});

const statusSchema = z.object({
  status: z.string(),
  comment: z.string().optional(),
});

export default tool(
  async ({ limit }, config) => {
    let res: Response;
    try {
      res = await fetch('https://codeforces.com/api/contest.list?gym=false', {
        signal: combineAbortSignal(config?.signal, 10_000),
      });
    } catch (error: unknown) {
      if (isCallerAbort(error, config?.signal)) {
        throw error;
      }
      if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
        throw new Error('Codeforces request timed out after 10 seconds.', { cause: error });
      }
      throw new Error('Codeforces network request failed.', { cause: error });
    }

    if (!res.ok) {
      throw new Error(`Codeforces request failed (HTTP ${res.status}).`);
    }

    let rawResponse: unknown;
    try {
      rawResponse = await res.json();
    } catch (error: unknown) {
      if (isCallerAbort(error, config?.signal)) {
        throw error;
      }
      if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
        throw new Error('Codeforces request timed out after 10 seconds.', { cause: error });
      }
      throw new Error('Codeforces returned invalid JSON.', { cause: error });
    }

    const status = statusSchema.safeParse(rawResponse);
    if (!status.success) {
      throw new Error('Malformed Codeforces API response.');
    }
    if (status.data.status !== 'OK') {
      const comment = status.data.comment ? `: ${status.data.comment}` : '.';
      throw new Error(`Codeforces API returned status "${status.data.status}"${comment}`);
    }

    const result = responseSchema.safeParse(rawResponse);
    if (!result.success) {
      throw new Error('Malformed Codeforces contest response.');
    }

    const upcomingContests: z.infer<typeof contestSchema>[] = [];
    for (const record of result.data.result) {
      const phaseResult = phaseSchema.safeParse(record);
      if (!phaseResult.success) {
        throw new Error('Malformed Codeforces contest response.');
      }
      if (phaseResult.data.phase !== 'BEFORE') {
        continue;
      }

      const contestResult = contestSchema.safeParse(record);
      if (!contestResult.success) {
        throw new Error('Malformed Codeforces contest response.');
      }
      upcomingContests.push(contestResult.data);
    }

    const contests = upcomingContests
      .sort((a, b) => a.startTimeSeconds - b.startTimeSeconds)
      .slice(0, limit);

    if (contests.length === 0) {
      return 'No upcoming Codeforces contests are scheduled.';
    }

    return contests
      .map((contest) => {
        const startTime = `${new Date(contest.startTimeSeconds * 1000)
          .toISOString()
          .slice(0, 16)
          .replace('T', ' ')} UTC`;
        const totalMinutes = Math.floor(contest.durationSeconds / 60);
        const duration = `${Math.floor(totalMinutes / 60)}h ${totalMinutes % 60}m`;
        const url = `https://codeforces.com/contests/${contest.id}`;

        return `${contest.name} - ${startTime} - ${duration} - ${url}`;
      })
      .join('\n');
  },
  {
    name: 'upcoming_contests',
    description:
      'List upcoming Codeforces contests with UTC start times and durations. Use when the user asks about scheduled Codeforces rounds or contests.',
    schema: z.object({
      limit: z
        .number()
        .int()
        .min(1)
        .max(10)
        .default(5)
        .describe('Number of upcoming contests to return (1 to 10, defaults to 5, e.g. 5).'),
    }),
  },
);
