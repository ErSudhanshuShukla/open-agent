import { tool } from 'langchain';
import { z } from 'zod';
import { combineAbortSignal } from '../utils/toolSignal.js';

const earthquakeSchema = z.object({
  properties: z.object({
    mag: z.number().nullable(),
    place: z.string().nullable().optional(),
    time: z.number(),
  }),
});

const responseSchema = z.object({
  features: z.array(earthquakeSchema),
});

export default tool(
  async ({ period, minMagnitude }, config) => {
    const url = `https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/${minMagnitude}_${period}.geojson`;

    const res = await fetch(url, {
      signal: combineAbortSignal(config?.signal, 10_000),
    });

    if (!res.ok) {
      throw new Error(`USGS earthquake lookup failed (HTTP ${res.status}).`);
    }

    const result = responseSchema.safeParse(await res.json());

    if (!result.success) {
      throw new Error('Invalid earthquake response from USGS.');
    }

    const earthquakes = result.data.features
      .filter((earthquake) => earthquake.properties.mag !== null)
      .sort(
        (a, b) =>
          (b.properties.mag ?? 0) - (a.properties.mag ?? 0),
      )
      .slice(0, 5);

    if (earthquakes.length === 0) {
      return `No earthquakes of magnitude ${minMagnitude} or more in the past ${period}.`;
    }

    const lines = earthquakes.map((earthquake) => {
      const { mag, place, time } = earthquake.properties;

      const location = place?.trim() || 'Unknown location';

      const date = new Date(time).toLocaleString('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
        timeZone: 'UTC',
      }).replace(',', '');

      return `M${mag}, ${location}, ${date} UTC`;
    });

    return lines.join('\n');
  },
  {
    name: 'recent_earthquakes',
    description:
      'List the strongest recent earthquakes worldwide from the past day or week, filtered by minimum magnitude.',
    schema: z.object({
      period: z
        .enum(['day', 'week'])
        .describe('Time period for recent earthquakes, e.g. day or week'),
      minMagnitude: z
        .enum(['2.5', '4.5'])
        .describe('Minimum earthquake magnitude, e.g. 2.5 or 4.5'),
    }),
  },
);
