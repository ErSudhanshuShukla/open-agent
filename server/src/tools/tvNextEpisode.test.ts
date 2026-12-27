import { afterEach, describe, expect, it, vi } from 'vitest';
import tvNextEpisode from './tvNextEpisode.js';

function mockFetch(body: unknown, status = 200) {
  const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status }));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

describe('tvNextEpisode tool', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('returns the upcoming episode with the air time in UTC', async () => {
    const fetchMock = mockFetch({
      name: 'Doctor Who',
      status: 'Running',
      _embedded: {
        nextepisode: { season: 2, number: 3, name: 'The Well', airstamp: '2027-01-05T20:00:00+05:30' },
      },
    });

    const result = await tvNextEpisode.invoke({ name: '  Doctor Who  ' });

    expect(result).toBe('Doctor Who: season 2, episode 3, "The Well", airs 2027-01-05 14:30 UTC.');
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      'https://api.tvmaze.com/singlesearch/shows?q=Doctor%20Who&embed=nextepisode',
    );
  });

  it('handles special episodes without a number or air time', async () => {
    mockFetch({
      name: 'Doctor Who',
      status: 'Running',
      _embedded: {
        nextepisode: { season: 2, number: null, name: 'Festive Special', airstamp: null },
      },
    });

    await expect(tvNextEpisode.invoke({ name: 'Doctor Who' })).resolves.toBe(
      'Doctor Who: season 2, special, "Festive Special", air time TBD.',
    );
  });

  it('says when there is no upcoming episode', async () => {
    mockFetch({ name: 'Friends', status: 'Ended' });

    await expect(tvNextEpisode.invoke({ name: 'Friends' })).resolves.toBe(
      'Friends has no upcoming episode (status: Ended).',
    );
  });

  it('treats null nextepisode and missing status as no upcoming episode', async () => {
    mockFetch({ name: 'Mystery Show', _embedded: { nextepisode: null } });

    await expect(tvNextEpisode.invoke({ name: 'Mystery Show' })).resolves.toBe(
      'Mystery Show has no upcoming episode (status: Unknown).',
    );
  });

  it('throws when the show is not found', async () => {
    mockFetch(null, 404);

    await expect(tvNextEpisode.invoke({ name: 'Nope' })).rejects.toThrow('No TV show found for "Nope".');
  });

  it('throws when the request fails', async () => {
    mockFetch(null, 500);

    await expect(tvNextEpisode.invoke({ name: 'Friends' })).rejects.toThrow('HTTP 500');
  });

  it('throws when the request times out', async () => {
    const timeoutError = new Error('timed out');
    timeoutError.name = 'TimeoutError';
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(timeoutError));

    await expect(tvNextEpisode.invoke({ name: 'Friends' })).rejects.toThrow(
      'TV episode lookup timed out after 10 seconds.',
    );
  });

  it('throws when TVmaze returns invalid JSON', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('not json', { status: 200 })));

    await expect(tvNextEpisode.invoke({ name: 'Friends' })).rejects.toThrow('TVmaze returned invalid JSON.');
  });

  it('throws when TVmaze cannot be reached', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('fetch failed')));

    await expect(tvNextEpisode.invoke({ name: 'Friends' })).rejects.toThrow('Could not reach TVmaze.');
  });

  it('throws when TVmaze returns unexpected data', async () => {
    mockFetch({ unexpected: true });

    await expect(tvNextEpisode.invoke({ name: 'Friends' })).rejects.toThrow(
      'TVmaze returned unexpected data.',
    );
  });
});
