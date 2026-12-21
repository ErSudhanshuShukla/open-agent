
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import airQualityTool from './airQuality.js';

const fetchMock = vi.fn<typeof fetch>();

const geocodingResponse = {
  results: [
    {
      name: 'Delhi',
      country: 'India',
      latitude: 28.65,
      longitude: 77.23,
    },
  ],
};

function mockSuccessfulApi(aqi: number) {
  fetchMock
    .mockResolvedValueOnce(
      new Response(JSON.stringify(geocodingResponse), {
        status: 200,
      }),
    )
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          current: {
            us_aqi: aqi,
            pm2_5: 105.7,
            pm10: 108,
          },
        }),
        { status: 200 },
      ),
    );
}

describe('air quality tool', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns air quality information for a found place', async () => {
    mockSuccessfulApi(245);

    const result = await airQualityTool.invoke({
      place: 'Delhi',
    });

    expect(result).toBe(
      'Delhi, India: US AQI 245 (very unhealthy), PM2.5 105.7 μg/m³, PM10 108 μg/m³',
    );

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it.each([
    [100, 'moderate'],
    [101, 'unhealthy for sensitive groups'],
  ] as const)(
    'returns the correct category for AQI %i',
    async (aqi, category) => {
      mockSuccessfulApi(aqi);

      const result = await airQualityTool.invoke({
        place: 'Delhi',
      });

      expect(result).toContain(`US AQI ${aqi} (${category})`);
    },
  );

  it('rejects whitespace-only place names without fetching', async () => {
    await expect(
      airQualityTool.invoke({ place: '   ' }),
    ).rejects.toThrow('Place name is required.');

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('throws an error when the place is not found', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ results: [] }), {
        status: 200,
      }),
    );

    await expect(
      airQualityTool.invoke({ place: 'Unknown City' }),
    ).rejects.toThrow(
      'Could not find a place called "Unknown City".',
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('throws an error when the air quality API fails', async () => {
    fetchMock
      .mockResolvedValueOnce(
        new Response(JSON.stringify(geocodingResponse), {
          status: 200,
        }),
      )
      .mockResolvedValueOnce(
        new Response('Server error', {
          status: 500,
        }),
      );

    await expect(
      airQualityTool.invoke({ place: 'Delhi' }),
    ).rejects.toThrow(
      'Failed to fetch current air quality.',
    );

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
