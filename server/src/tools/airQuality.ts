import { tool } from 'langchain';
import { z } from 'zod';
import { combineAbortSignal, isCallerAbort } from '../utils/toolSignal.js';

interface GeocodingResponse {
  results?: Array<{
    name: string;
    country?: string;
    latitude: number;
    longitude: number;
  }>;
}

interface AirQualityResponse {
  current?: {
    us_aqi?: unknown;
    pm2_5?: unknown;
    pm10?: unknown;
  };
}

function getAqiCategory(aqi: number): string {
  if (aqi <= 50) return 'good';
  if (aqi <= 100) return 'moderate';
  if (aqi <= 150) return 'unhealthy for sensitive groups';
  if (aqi <= 200) return 'unhealthy';
  if (aqi <= 300) return 'very unhealthy';
  return 'hazardous';
}

export default tool(
  async ({ place }, config) => {
    const trimmedPlace = place.trim();

    if (!trimmedPlace) {
      throw new Error('Place name is required.');
    }

    const geocodingUrl = new URL(
      'https://geocoding-api.open-meteo.com/v1/search',
    );

    geocodingUrl.search = new URLSearchParams({
      name: trimmedPlace,
      count: '1',
    }).toString();

    let geocodingResponse: Response;

    try {
      geocodingResponse = await fetch(geocodingUrl, {
        signal: combineAbortSignal(config?.signal, 10_000),
      });
    } catch (error) {
      if (isCallerAbort(error, config?.signal)) throw error;
      throw new Error('Failed to fetch location data.');
    }

    if (!geocodingResponse.ok) {
      throw new Error('Failed to fetch location data.');
    }

    const geocodingData =
      (await geocodingResponse.json()) as GeocodingResponse;

    const city = geocodingData.results?.[0];

    if (!city) {
      throw new Error(
        `Could not find a place called "${trimmedPlace}".`,
      );
    }

    config?.signal?.throwIfAborted();

    const airQualityUrl = new URL(
      'https://air-quality-api.open-meteo.com/v1/air-quality',
    );

    airQualityUrl.search = new URLSearchParams({
      latitude: String(city.latitude),
      longitude: String(city.longitude),
      current: 'us_aqi,pm2_5,pm10',
    }).toString();

    let airQualityResponse: Response;

    try {
      airQualityResponse = await fetch(airQualityUrl, {
        signal: combineAbortSignal(config?.signal, 10_000),
      });
    } catch (error) {
      if (isCallerAbort(error, config?.signal)) throw error;
      throw new Error('Failed to fetch current air quality.');
    }

    if (!airQualityResponse.ok) {
      throw new Error('Failed to fetch current air quality.');
    }

    const airQualityData =
      (await airQualityResponse.json()) as AirQualityResponse;

    const current = airQualityData.current;

    if (
      !current ||
      typeof current.us_aqi !== 'number' ||
      !Number.isFinite(current.us_aqi) ||
      current.us_aqi < 0 ||
      typeof current.pm2_5 !== 'number' ||
      !Number.isFinite(current.pm2_5) ||
      current.pm2_5 < 0 ||
      typeof current.pm10 !== 'number' ||
      !Number.isFinite(current.pm10) ||
      current.pm10 < 0
    ) {
      throw new Error('Air quality data is missing or invalid.');
    }

    const category = getAqiCategory(current.us_aqi);
    const location = city.country
      ? `${city.name}, ${city.country}`
      : city.name;

    return `${location}: US AQI ${current.us_aqi} (${category}), PM2.5 ${current.pm2_5} μg/m³, PM10 ${current.pm10} μg/m³`;
  },
  {
    name: 'air_quality',
    description:
      'Get the current US Air Quality Index, PM2.5 and PM10 for a place. Use this tool when someone asks about air pollution or air quality in a city.',
    schema: z.object({
      place: z
        .string()
        .describe('Name of the city or place, e.g. Delhi'),
    }),
  },
);
