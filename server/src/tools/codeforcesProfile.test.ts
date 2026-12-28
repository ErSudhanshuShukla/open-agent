import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import codeforcesProfile from './codeforcesProfile.js';

describe('Codeforces profile tool', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('returns current and best rating information for a rated user', async () => {
    vi.mocked(fetch).mockResolvedValue(
      Response.json({
        status: 'OK',
        result: [
          {
            handle: 'tourist',
            rating: 3821,
            rank: 'legendary grandmaster',
            maxRating: 3979,
            maxRank: 'legendary grandmaster',
          },
        ],
      }),
    );

    const result = await codeforcesProfile.invoke({ handle: 'tourist' });

    expect(JSON.parse(result)).toEqual({
      handle: 'tourist',
      rating: 3821,
      rank: 'legendary grandmaster',
      bestRating: 3979,
      bestRank: 'legendary grandmaster',
      profileLink: 'https://codeforces.com/profile/tourist',
    });

    expect(fetch).toHaveBeenCalledWith(
      'https://codeforces.com/api/user.info?handles=tourist',
      expect.objectContaining({
        signal: expect.any(AbortSignal),
      }),
    );
  });

  it('returns a friendly message for an unrated user', async () => {
    vi.mocked(fetch).mockResolvedValue(
      Response.json({
        status: 'OK',
        result: [{ handle: 'newcontestant' }],
      }),
    );

    const result = await codeforcesProfile.invoke({
      handle: '  newcontestant  ',
    });

    expect(result).toBe('newcontestant has no contest rating yet.');
  });

  it('throws when Codeforces cannot find the handle', async () => {
    vi.mocked(fetch).mockResolvedValue(
      Response.json(
        {
          status: 'FAILED',
          comment: ' User not found ',
        },
        { status: 400 },
      ),
    );

    await expect(codeforcesProfile.invoke({ handle: 'missing_user' })).rejects.toThrow(
      'No Codeforces user found for "missing_user".',
    );
  });

  it('reports a service error when Codeforces returns FAILED with HTTP 500', async () => {
    vi.mocked(fetch).mockResolvedValue(
      Response.json(
        {
          status: 'FAILED',
          comment: 'Service unavailable',
        },
        { status: 500 },
      ),
    );

    await expect(codeforcesProfile.invoke({ handle: 'tourist' })).rejects.toThrow(
      'Codeforces API request failed with HTTP 500.',
    );
  });

  it('reports invalid JSON for a non-JSON error response', async () => {
    vi.mocked(fetch).mockResolvedValue(
      new Response('Service temporarily unavailable', {
        status: 503,
        headers: { 'content-type': 'text/plain' },
      }),
    );

    await expect(codeforcesProfile.invoke({ handle: 'tourist' })).rejects.toThrow(
      'Codeforces returned invalid JSON.',
    );
  });

  it('throws a clear error for a failed HTTP response', async () => {
    vi.mocked(fetch).mockResolvedValue(
      Response.json(
        {
          status: 'OK',
          result: [
            {
              handle: 'tourist',
              rating: 3821,
              rank: 'legendary grandmaster',
              maxRating: 3979,
              maxRank: 'legendary grandmaster',
            },
          ],
        },
        { status: 500 },
      ),
    );

    await expect(codeforcesProfile.invoke({ handle: 'tourist' })).rejects.toThrow(
      'Codeforces API request failed with HTTP 500.',
    );
  });

  it('rejects an invalid handle before calling fetch', async () => {
    await expect(codeforcesProfile.invoke({ handle: 'bad handle!' })).rejects.toThrow(
      'Invalid Codeforces handle',
    );

    expect(fetch).not.toHaveBeenCalled();
  });

  it('uses a 10-second request timeout', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout');

    vi.mocked(fetch).mockResolvedValue(
      Response.json({
        status: 'OK',
        result: [{ handle: 'tourist', rating: 3821, rank: 'legendary grandmaster' }],
      }),
    );

    await codeforcesProfile.invoke({ handle: 'tourist' });

    expect(timeout).toHaveBeenCalledWith(10_000);
  });
});
