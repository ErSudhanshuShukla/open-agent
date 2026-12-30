import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import sunriseSunset from './sunriseSunset.js';

const fetchMock = vi.fn<typeof fetch>();
const location = {
  results: [{ name: 'Panjim', admin1: 'Goa', country: 'India', latitude: 15.49, longitude: 73.82 }],
};
const daily = {
  time: ['2026-12-24'],
  sunrise: ['2026-12-24T06:56'],
  sunset: ['2026-12-24T18:10'],
  daylight_duration: [40440],
};

function mockForecast(data: unknown) {
  fetchMock
    .mockResolvedValueOnce(Response.json(location))
    .mockResolvedValueOnce(Response.json({ timezone: 'Asia/Kolkata', daily: data }));
}

describe('sunrise_sunset', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    fetchMock.mockReset();
    vi.unstubAllGlobals();
  });

  it('looks up the trimmed place and reports local times without converting them', async () => {
    mockForecast(daily);

    const result = await sunriseSunset.invoke({ place: ' Panaji ' });
    expect(result).toBe(
      'Panjim, Goa, India on 2026-12-24 (Asia/Kolkata): Sunrise 06:56, Sunset 18:10, Day length 11h 14m.',
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [search, forecast] = fetchMock.mock.calls.map(([url]) => new URL(String(url)));
    expect(search.hostname).toBe('geocoding-api.open-meteo.com');
    expect(search.searchParams.get('name')).toBe('Panjim');
    expect(forecast.hostname).toBe('api.open-meteo.com');
    expect(Object.fromEntries(forecast.searchParams)).toEqual({
      latitude: '15.49',
      longitude: '73.82',
      daily: 'sunrise,sunset,daylight_duration',
      timezone: 'auto',
      forecast_days: '1',
    });
    for (const [, options] of fetchMock.mock.calls) {
      expect(options?.signal).toBeInstanceOf(AbortSignal);
    }
  });

  it.each(['   ', 'x'.repeat(101)])('rejects invalid place input before fetching: %s', async (place) => {
    await expect(sunriseSunset.invoke({ place })).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each(['Goa', ' panAJI ', 'Panjim', 'Panaji, Goa, India'])(
    'resolves %s to Goa’s capital',
    async (place) => {
      mockForecast(daily);
      const result = await sunriseSunset.invoke({ place });
      const search = new URL(String(fetchMock.mock.calls[0][0]));
      expect(search.searchParams.get('name')).toBe('Panjim');
      expect(search.searchParams.get('countryCode')).toBe('IN');
      expect(result).toContain('Panjim, Goa, India');
    },
  );

  it.each([
    ['Goa', 'Genoa', 'Liguria'],
    ['Panaji', 'Panajijay', 'Chimaltenango'],
    ['Goa', 'Panjim', 'Xinjiang'],
  ])('rejects a misleading match for %s in %s, %s', async (place, name, admin1) => {
    fetchMock.mockResolvedValueOnce(
      Response.json({ results: [{ name, admin1, latitude: 1, longitude: 2 }] }),
    );
    await expect(sunriseSunset.invoke({ place })).rejects.toThrow(`Unable to find the location "${place}".`);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('stops after geocoding an unknown place', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ results: [] }));

    await expect(sunriseSunset.invoke({ place: ' Atlantis ' })).rejects.toThrow(
      'Unable to find the location "Atlantis".',
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const search = new URL(String(fetchMock.mock.calls[0][0]));
    expect(search.searchParams.get('name')).toBe('Atlantis');
    expect(search.searchParams.has('countryCode')).toBe(false);
  });

  it('keeps the original search name and local time for other cities', async () => {
    fetchMock
      .mockResolvedValueOnce(
        Response.json({ results: [{ name: 'London', latitude: 51.51, longitude: -0.13 }] }),
      )
      .mockResolvedValueOnce(Response.json({ timezone: 'Europe/London', daily }));
    const result = await sunriseSunset.invoke({ place: ' London ' });
    const search = new URL(String(fetchMock.mock.calls[0][0]));
    expect(search.searchParams.get('name')).toBe('London');
    expect(search.searchParams.has('countryCode')).toBe(false);
    expect(result).toContain('London on 2026-12-24 (Europe/London): Sunrise 06:56');
  });

  it('reports failed forecast requests', async () => {
    fetchMock
      .mockResolvedValueOnce(Response.json(location))
      .mockResolvedValueOnce(new Response(null, { status: 503 }));
    await expect(sunriseSunset.invoke({ place: 'Panaji' })).rejects.toThrow('HTTP 503');
  });

  it('rounds duration seconds to the nearest minute, including an hour rollover', async () => {
    mockForecast({ ...daily, sunset: ['2026-12-24T18:56'], daylight_duration: [43199.5] });
    expect(await sunriseSunset.invoke({ place: 'Panaji' })).toContain('Day length 12h 0m');
  });

  it('reports timeouts', async () => {
    fetchMock.mockRejectedValueOnce(new DOMException('Timeout', 'TimeoutError'));
    await expect(sunriseSunset.invoke({ place: 'Panaji' })).rejects.toThrow('timed out');
  });

  it.each([undefined, { ...daily, sunset: [] }, { ...daily, daylight_duration: [null] }])(
    'rejects missing or malformed daily data',
    async (data) => {
      mockForecast(data);
      await expect(sunriseSunset.invoke({ place: 'Panaji' })).rejects.toThrow('unexpected data');
    },
  );
});
