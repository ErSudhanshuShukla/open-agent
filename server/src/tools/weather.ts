import { tool } from 'langchain';
import { z } from 'zod';
import { combineAbortSignal, isCallerAbort } from '../utils/toolSignal.js';

const BASE_GEOCODING_URL = 'https://geocoding-api.open-meteo.com/v1/search';

const BASE_FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';

const FETCH_TIMEOUT = 10_000;

interface GeocodingResult {
  name: string;
  latitude: number;
  longitude: number;
  country?: string;
  admin1?: string;
}

interface GeocodingResponse {
  results?: GeocodingResult[];
}

interface ForecastResponse {
  current?: {
    temperature_2m?: number;
    weather_code?: number;
  };
}

const weatherConditions: Record<number, string> = {
  0: 'Clear sky',
  1: 'Mainly clear',
  2: 'Partly cloudy',
  3: 'Overcast',
  45: 'Fog',
  48: 'Depositing rime fog',
  51: 'Light drizzle',
  53: 'Moderate drizzle',
  55: 'Dense drizzle',
  56: 'Freezing drizzle',
  57: 'Dense freezing drizzle',
  61: 'Slight rain',
  63: 'Moderate rain',
  65: 'Heavy rain',
  66: 'Light freezing rain',
  67: 'Heavy freezing rain',
  71: 'Slight snowfall',
  73: 'Moderate snowfall',
  75: 'Heavy snowfall',
  77: 'Snow grains',
  80: 'Slight rain showers',
  81: 'Moderate rain showers',
  82: 'Violent rain showers',
  85: 'Slight snow showers',
  86: 'Heavy snow showers',
  95: 'Thunderstorm',
  96: 'Thunderstorm with slight hail',
  99: 'Thunderstorm with heavy hail',
};

async function fetchJson<T>(url: string, callerSignal?: AbortSignal): Promise<T> {
  let response: Response;

  try {
    response = await fetch(url, {
      signal: combineAbortSignal(callerSignal, FETCH_TIMEOUT),
    });
  } catch (error) {
    if (isCallerAbort(error, callerSignal)) {
      throw error;
    }

    if (error instanceof Error && error.name === 'TimeoutError') {
      throw new Error('Weather request timed out after 10 seconds.');
    }

    throw new Error('Unable to connect to the weather service.');
  }

  if (!response.ok) {
    throw new Error(`Weather service returned an HTTP error (${response.status}).`);
  }

  try {
    return (await response.json()) as T;
  } catch (error) {
    if (isCallerAbort(error, callerSignal)) {
      throw error;
    }
    throw new Error('Weather service returned an invalid response.');
  }
}

/** Returns current weather conditions for a given place. */
export default tool(
  async ({ place }, config) => {
    const geocodingUrl = new URL(BASE_GEOCODING_URL);

    geocodingUrl.search = new URLSearchParams({
      name: place,
      count: '1',
      language: 'en',
      format: 'json',
    }).toString();

    const geocodingData = await fetchJson<GeocodingResponse>(geocodingUrl.toString(), config?.signal);

    const location = geocodingData.results?.[0];

    if (!location) {
      throw new Error(`Unable to find the location "${place}".`);
    }

    if (!Number.isFinite(location.latitude) || !Number.isFinite(location.longitude)) {
      throw new Error('Weather service returned invalid location coordinates.');
    }

    config?.signal?.throwIfAborted();

    const forecastUrl = new URL(BASE_FORECAST_URL);

    forecastUrl.search = new URLSearchParams({
      latitude: String(location.latitude),
      longitude: String(location.longitude),
      current: 'temperature_2m,weather_code',
    }).toString();

    const forecastData = await fetchJson<ForecastResponse>(forecastUrl.toString(), config?.signal);

    const current = forecastData.current;

    if (!current || typeof current.temperature_2m !== 'number' || typeof current.weather_code !== 'number') {
      throw new Error('Weather service returned incomplete current conditions.');
    }

    const placeName = [location.name, location.admin1, location.country].filter(Boolean).join(', ');

    return JSON.stringify({
      place: placeName,
      temperature: current.temperature_2m,
      conditions: weatherConditions[current.weather_code] ?? 'Unknown conditions',
    });
  },
  {
    name: 'get_current_weather',
    description:
      'Gets the current weather, temperature and conditions for a city or place. Use this tool when users ask about current weather in a location.',
    schema: z.object({
      place: z
        .string()
        .trim()
        .min(1, 'Place cannot be empty.')
        .max(100, 'Place name is too long.')
        .describe('City or place name, e.g. Pune or Mumbai'),
    }),
  },
);
