import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import recentEarthquakes from './recentEarthquakes.js';

describe('recent earthquakes tool', () => {
  const input = { period: 'day', minMagnitude: '2.5' } as const;

  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('sorts earthquakes by magnitude and returns a maximum of five', async () => {
    const earthquakes = [
      { properties: { mag: 3.1, place: 'Location A', time: Date.UTC(2026, 0, 1) } },
      { properties: { mag: 5.2, place: 'Location B', time: Date.UTC(2026, 0, 2) } },
      { properties: { mag: 4.0, place: 'Location C', time: Date.UTC(2026, 0, 3) } },
      { properties: { mag: 6.1, place: 'Location D', time: Date.UTC(2026, 0, 4) } },
      { properties: { mag: 2.9, place: 'Location E', time: Date.UTC(2026, 0, 5) } },
      { properties: { mag: 5.8, place: 'Location F', time: Date.UTC(2026, 0, 6) } },
      { properties: { mag: 4.7, place: 'Location G', time: Date.UTC(2026, 0, 7) } },
    ];

    vi.mocked(fetch).mockResolvedValue(Response.json({ features: earthquakes }));

    const result = await recentEarthquakes.invoke(input);

    expect(typeof result).toBe('string');

    if (typeof result !== 'string') {
      throw new Error('Expected earthquake tool to return a string.');
    }

    const lines = result.split('\n');

    expect(lines).toHaveLength(5);
    expect(lines.map((line) => line.split(',')[0])).toEqual(['M6.1', 'M5.8', 'M5.2', 'M4.7', 'M4']);
  });

  it('reports an empty earthquake feed', async () => {
    vi.mocked(fetch).mockResolvedValue(Response.json({ features: [] }));

    await expect(recentEarthquakes.invoke(input)).resolves.toBe(
      'No earthquakes of magnitude 2.5 or more in the past day.',
    );
  });

  it.each([
    { period: 'day', minMagnitude: '2.5' },
    { period: 'week', minMagnitude: '4.5' },
  ] as const)(
    'constructs the correct USGS URL for $period and magnitude $minMagnitude',
    async (toolInput) => {
      const timeout = vi.spyOn(AbortSignal, 'timeout');

      vi.mocked(fetch).mockResolvedValue(Response.json({ features: [] }));

      await recentEarthquakes.invoke(toolInput);

      expect(fetch).toHaveBeenCalledWith(
        `https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/${toolInput.minMagnitude}_${toolInput.period}.geojson`,
        { signal: expect.any(AbortSignal) },
      );

      expect(timeout).toHaveBeenCalledWith(10_000);
    },
  );

  it('reports USGS HTTP errors', async () => {
    vi.mocked(fetch).mockResolvedValue(new Response(null, { status: 503 }));

    await expect(recentEarthquakes.invoke(input)).rejects.toThrow('HTTP 503');
  });
});
