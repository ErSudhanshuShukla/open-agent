import { tool } from 'langchain';
import { z } from 'zod';
import { combineAbortSignal, isCallerAbort } from '../utils/toolSignal.js';

const GEOCODING_URL = 'https://geocoding-api.open-meteo.com/v1/search';
const EARTH_RADIUS_KM = 6371;
const MILES_PER_KM = 0.621371;

interface Coordinates {
  latitude: number;
  longitude: number;
}

interface Place extends Coordinates {
  name: string;
  admin1?: string;
  country?: string;
}

const toRadians = (degrees: number) => (degrees * Math.PI) / 180;

/** Straight-line distance between two points on Earth, in kilometres. */
export function haversineKm(from: Coordinates, to: Coordinates): number {
  const latitudeDifference = toRadians(to.latitude - from.latitude);
  const longitudeDifference = toRadians(to.longitude - from.longitude);

  const a =
    Math.sin(latitudeDifference / 2) ** 2 +
    Math.cos(toRadians(from.latitude)) *
      Math.cos(toRadians(to.latitude)) *
      Math.sin(longitudeDifference / 2) ** 2;

  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(a));
}

async function findPlace(query: string, callerSignal?: AbortSignal): Promise<Place> {
  const url = new URL(GEOCODING_URL);
  url.search = new URLSearchParams({ name: query, count: '1', language: 'en', format: 'json' }).toString();

  let response: Response;
  try {
    response = await fetch(url, { signal: combineAbortSignal(callerSignal, 10_000) });
  } catch (error) {
    if (isCallerAbort(error, callerSignal)) {
      throw error;
    }
    if (error instanceof Error && error.name === 'TimeoutError') {
      throw new Error(`Looking up "${query}" timed out after 10 seconds.`);
    }
    throw new Error(`Unable to connect to the geocoding service while looking up "${query}".`);
  }

  if (!response.ok) {
    throw new Error(`Geocoding service returned an HTTP error (${response.status}) for "${query}".`);
  }

  let data: { results?: Place[] };
  try {
    data = (await response.json()) as { results?: Place[] };
  } catch (error) {
    if (isCallerAbort(error, callerSignal)) {
      throw error;
    }
    throw new Error(`Geocoding service returned an invalid response for "${query}".`);
  }

  const place = data?.results?.[0];
  if (!place) {
    throw new Error(`Unable to find the place "${query}".`);
  }

  if (!place.name || !Number.isFinite(place.latitude) || !Number.isFinite(place.longitude)) {
    throw new Error(`Geocoding service returned unexpected data for "${query}".`);
  }

  return place;
}

const describePlace = ({ name, admin1, country }: Place) =>
  [name, admin1, country].filter(Boolean).join(', ');

/** Returns the straight-line distance between two places. */
export default tool(
  async ({ from, to }, config) => {
    const [start, end] = await Promise.all([findPlace(from, config?.signal), findPlace(to, config?.signal)]);
    const kilometres = haversineKm(start, end);

    return `${describePlace(start)} to ${describePlace(end)}: ${Math.round(kilometres)} km (${Math.round(kilometres * MILES_PER_KM)} miles) in a straight line, not the road distance.`;
  },
  {
    name: 'distance_between',
    description:
      'Gets the straight-line distance between two places. Use this tool when users ask how far one city or place is from another.',
    schema: z.object({
      from: z
        .string()
        .trim()
        .min(1, 'Place cannot be empty.')
        .max(100, 'Place name is too long.')
        .describe('Starting city or place name, e.g. Pune'),
      to: z
        .string()
        .trim()
        .min(1, 'Place cannot be empty.')
        .max(100, 'Place name is too long.')
        .describe('Destination city or place name, e.g. Goa'),
    }),
  },
);
