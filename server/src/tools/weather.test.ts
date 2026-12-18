import { afterEach, describe, expect, it, vi } from 'vitest';
import weather from './weather.js';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('weather tool', () => {
  it('returns current weather for a valid place', async () => {
    const mockFetch = vi.fn();

    mockFetch
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            results: [
              {
                name: 'Pune',
                latitude: 18.52,
                longitude: 73.85,
                admin1: 'Maharashtra',
                country: 'India',
              },
            ],
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            current: {
              temperature_2m: 27,
              weather_code: 2,
            },
          }),
          { status: 200 },
        ),
      );

    vi.stubGlobal('fetch', mockFetch);

    const result = await weather.invoke({ place: 'Pune' });
    const parsed = JSON.parse(result);

    expect(parsed).toEqual({
      place: 'Pune, Maharashtra, India',
      temperature: 27,
      conditions: 'Partly cloudy',
    });

    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it('throws an error when the location is not found', async () => {
    const mockFetch = vi.fn().mockResolvedValueOnce(
      new Response(JSON.stringify({ results: [] }), {
        status: 200,
      }),
    );

    vi.stubGlobal('fetch', mockFetch);

    await expect(weather.invoke({ place: 'UnknownPlace123' })).rejects.toThrow('Unable to find the location');

    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('throws an error when the geocoding API fails', async () => {
    const mockFetch = vi.fn().mockResolvedValueOnce(
      new Response('Service unavailable', {
        status: 503,
      }),
    );

    vi.stubGlobal('fetch', mockFetch);

    await expect(weather.invoke({ place: 'Pune' })).rejects.toThrow('HTTP error (503)');

    expect(mockFetch).toHaveBeenCalledTimes(1);
  });
});
