import { tool } from 'langchain';
import { z } from 'zod';

const locationSchema = z.object({
  name: z.string().trim().min(1),
  admin1: z.string().optional(),
  country: z.string().optional(),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
});
const locations = z.object({ results: z.array(locationSchema).optional() });

const localTime = z.iso.datetime({ local: true, precision: -1 }).refine((value) => !value.endsWith('Z'));
const forecast = z.object({
  timezone: z.string().trim().min(1),
  daily: z.object({
    time: z.tuple([z.iso.date()]),
    sunrise: z.tuple([localTime]),
    sunset: z.tuple([localTime]),
    daylight_duration: z.tuple([z.number().min(0).max(86400)]),
  }),
});

async function fetchData<T>(url: URL, schema: z.ZodType<T>): Promise<T> {
  const signal = AbortSignal.timeout(10_000);
  let response: Response;
  let data: unknown;
  try {
    response = await fetch(url.toString(), { signal });
    if (response.ok) data = await response.json();
  } catch (error) {
    if (signal.aborted || (error instanceof Error && error.name === 'TimeoutError')) {
      throw new Error('Open-Meteo request timed out after 10 seconds.');
    }
    if (error instanceof SyntaxError) throw new Error('Open-Meteo returned invalid JSON.');
    throw new Error('Unable to connect to Open-Meteo.');
  }

  if (!response.ok) throw new Error(`Open-Meteo request failed (HTTP ${response.status}).`);
  const parsed = schema.safeParse(data);
  if (!parsed.success) throw new Error('Open-Meteo returned unexpected data.');
  return parsed.data;
}

async function findLocation(place: string) {
  // Open-Meteo lists Goa's capital as Panjim. Searching for Goa alone can return Genoa.
  const name = place
    .toLowerCase()
    .replace(/,\s*india$/, '')
    .replace(/,\s*goa$/, '');
  const usePanjim = ['goa', 'panaji', 'panjim'].includes(name);

  const search = new URL('https://geocoding-api.open-meteo.com/v1/search');
  search.searchParams.set('name', usePanjim ? 'Panjim' : place);
  search.searchParams.set('count', '1');
  if (usePanjim) search.searchParams.set('countryCode', 'IN');

  const { results } = await fetchData(search, locations);
  const match = results?.[0];
  const wrongCapital = usePanjim && (match?.name !== 'Panjim' || match.admin1 !== 'Goa');
  if (!match || wrongCapital) {
    throw new Error(`Unable to find the location "${place}".`);
  }
  return match;
}

export default tool(
  async ({ place }) => {
    const location = await findLocation(place);
    const url = new URL('https://api.open-meteo.com/v1/forecast');
    url.search = new URLSearchParams({
      latitude: String(location.latitude),
      longitude: String(location.longitude),
      daily: 'sunrise,sunset,daylight_duration',
      timezone: 'auto',
      forecast_days: '1',
    }).toString();

    const { timezone, daily } = await fetchData(url, forecast);
    const name = [location.name, location.admin1, location.country].filter(Boolean).join(', ');
    const minutes = Math.round(daily.daylight_duration[0] / 60);
    // Open-Meteo already returns local clock times with timezone=auto.
    const sunrise = daily.sunrise[0].split('T')[1];
    const sunset = daily.sunset[0].split('T')[1];
    const length = `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
    return `${name} on ${daily.time[0]} (${timezone}): Sunrise ${sunrise}, Sunset ${sunset}, Day length ${length}.`;
  },
  {
    name: 'sunrise_sunset',
    description: "Use when asked for today's local sunrise, sunset or length of daylight at a place.",
    schema: z.object({
      place: z.string().trim().min(1).max(100).describe('City or place name. Example: "Panaji".'),
    }),
  },
);
