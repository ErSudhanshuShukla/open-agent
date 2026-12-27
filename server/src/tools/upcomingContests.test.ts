import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import upcomingContests from './upcomingContests.js';

interface Contest {
  id: number;
  name: string;
  phase: string;
  startTimeSeconds: number;
  durationSeconds: number;
}

function contest(
  id: number,
  startTimeSeconds: number,
  overrides: Partial<Contest> = {},
): Contest {
  return {
    id,
    name: `Contest ${id}`,
    phase: 'BEFORE',
    startTimeSeconds,
    durationSeconds: 7_200,
    ...overrides,
  };
}

function response(contests: readonly Partial<Contest>[]): Response {
  return Response.json({ status: 'OK', result: contests });
}

describe('upcoming contests tool', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('filters to upcoming contests and sorts them by start time', async () => {
    vi.mocked(fetch).mockResolvedValue(
      response([
        contest(3, 1_767_398_400, { name: 'Later contest' }),
        contest(4, 1_767_312_000, { phase: 'FINISHED' }),
        contest(1, 1_767_225_600, { name: 'Earlier contest' }),
      ]),
    );

    await expect(upcomingContests.invoke({ limit: 10 })).resolves.toBe(
      [
        'Earlier contest - 2026-01-01 00:00 UTC - 2h 0m - https://codeforces.com/contests/1',
        'Later contest - 2026-01-03 00:00 UTC - 2h 0m - https://codeforces.com/contests/3',
      ].join('\n'),
    );
  });

  it('ignores an incomplete finished contest and includes a valid upcoming contest', async () => {
    vi.mocked(fetch).mockResolvedValue(
      response([
        {
          id: 4,
          name: 'Old contest',
          phase: 'FINISHED',
          durationSeconds: 7200,
        },
        contest(1, 1_767_225_600, { name: 'Valid upcoming contest' }),
      ]),
    );

    await expect(upcomingContests.invoke({ limit: 10 })).resolves.toBe(
      'Valid upcoming contest - 2026-01-01 00:00 UTC - 2h 0m - https://codeforces.com/contests/1',
    );
  });

  it('defaults to five contests', async () => {
    vi.mocked(fetch).mockResolvedValue(
      response(
        Array.from({ length: 7 }, (_, index) =>
          contest(index + 1, 1_767_052_800 + index * 86_400),
        ),
      ),
    );

    const result = await upcomingContests.invoke({});

    expect(result.split('\n')).toHaveLength(5);
    expect(result).toContain('/contests/5');
    expect(result).not.toContain('/contests/6');
  });

  it('applies a custom limit after sorting', async () => {
    vi.mocked(fetch).mockResolvedValue(
      response([
        contest(3, 1_767_398_400),
        contest(1, 1_767_225_600),
        contest(2, 1_767_312_000),
      ]),
    );

    const result = await upcomingContests.invoke({ limit: 2 });

    expect(result.split('\n')).toHaveLength(2);
    expect(result).toContain('/contests/1');
    expect(result).toContain('/contests/2');
    expect(result).not.toContain('/contests/3');
  });

  it('returns the exact empty-result message', async () => {
    vi.mocked(fetch).mockResolvedValue(response([contest(1, 1_767_052_800, { phase: 'CODING' })]));

    await expect(upcomingContests.invoke({})).resolves.toBe(
      'No upcoming Codeforces contests are scheduled.',
    );
  });

  it('formats a duration with hours and remaining minutes', async () => {
    vi.mocked(fetch).mockResolvedValue(
      response([contest(1, 1_767_225_600, { durationSeconds: 8_100 })]),
    );

    await expect(upcomingContests.invoke({})).resolves.toBe(
      'Contest 1 - 2026-01-01 00:00 UTC - 2h 15m - https://codeforces.com/contests/1',
    );
  });

  it('uses the exact endpoint and a 10-second timeout', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    vi.mocked(fetch).mockResolvedValue(response([]));

    await upcomingContests.invoke({});

    expect(fetch).toHaveBeenCalledWith('https://codeforces.com/api/contest.list?gym=false', {
      signal: expect.any(AbortSignal),
    });
    expect(timeout).toHaveBeenCalledWith(10_000);
  });

  it('reports HTTP failures', async () => {
    vi.mocked(fetch).mockResolvedValue(new Response(null, { status: 503 }));

    await expect(upcomingContests.invoke({})).rejects.toThrow('HTTP 503');
  });

  it('reports API status failures and includes the API comment', async () => {
    vi.mocked(fetch).mockResolvedValue(
      Response.json({ status: 'FAILED', comment: 'Service unavailable' }),
    );

    await expect(upcomingContests.invoke({})).rejects.toThrow(
      'Codeforces API returned status "FAILED": Service unavailable',
    );
  });

  it.each([
    null,
    { status: 'OK', result: {} },
    { status: 'OK', result: [{ id: 1, name: 'Missing phase', startTimeSeconds: 1_767_052_800, durationSeconds: 7_200 }] },
    { status: 'OK', result: [{ ...contest(1, 1_767_052_800), id: '1' }] },
    { status: 'OK', result: [{ ...contest(1, 1_767_052_800), name: '' }] },
    { status: 'OK', result: [{ ...contest(1, 1_767_052_800), startTimeSeconds: -1 }] },
    { status: 'OK', result: [{ ...contest(1, 1_767_052_800), durationSeconds: -1 }] },
    { status: 'OK', result: [{ id: 1, name: 'Missing start time', phase: 'BEFORE', durationSeconds: 7_200 }] },
  ])('rejects malformed response or contest records', async (body) => {
    vi.mocked(fetch).mockResolvedValue(Response.json(body));

    await expect(upcomingContests.invoke({})).rejects.toThrow(/Malformed Codeforces/);
  });

  it('reports invalid JSON', async () => {
    vi.mocked(fetch).mockResolvedValue(new Response('{invalid json'));

    await expect(upcomingContests.invoke({})).rejects.toThrow('Codeforces returned invalid JSON');
  });

  it('reports a timeout while reading the response body', async () => {
    const res = new Response();
    vi.spyOn(res, 'json').mockRejectedValue(new DOMException('Timed out', 'TimeoutError'));
    vi.mocked(fetch).mockResolvedValue(res);

    await expect(upcomingContests.invoke({})).rejects.toThrow(
      'Codeforces request timed out after 10 seconds.',
    );
  });

  it('reports a request timeout', async () => {
    vi.mocked(fetch).mockRejectedValue(new DOMException('Timed out', 'TimeoutError'));

    await expect(upcomingContests.invoke({})).rejects.toThrow(
      'Codeforces request timed out after 10 seconds.',
    );
  });

  it('reports a network failure', async () => {
    vi.mocked(fetch).mockRejectedValue(new Error('Connection refused'));

    await expect(upcomingContests.invoke({})).rejects.toThrow('Codeforces network request failed.');
  });

  it('rejects limits outside the supported range', async () => {
    await expect(upcomingContests.invoke({ limit: 11 })).rejects.toThrow();
    expect(fetch).not.toHaveBeenCalled();
  });
});
