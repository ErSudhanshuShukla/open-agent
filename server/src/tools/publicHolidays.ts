import { tool } from 'langchain';
import validator from 'validator';
import { z } from 'zod';
import { combineAbortSignal } from '../utils/toolSignal.js';

const countryCode = z
  .string()
  .trim()
  .regex(/^[A-Za-z]{2}$/)
  .toUpperCase()
  .refine(validator.isISO31661Alpha2, 'Invalid ISO country code');

const holidaySchema = z.object({
  name: z.string().trim().min(1),
  date: z.object({ iso: z.iso.date() }),
});

const responseSchema = z.object({
  meta: z.object({ code: z.literal(200) }),
  response: z.object({ holidays: z.array(holidaySchema) }),
});

export default tool(
  async ({ country, year }, config) => {
    const apiKey = process.env.CALENDARIFIC_API_KEY?.trim();
    if (!apiKey) throw new Error('Set CALENDARIFIC_API_KEY to look up public holidays.');

    const params = new URLSearchParams({ api_key: apiKey, country, year: String(year), type: 'national' });
    const res = await fetch(`https://calendarific.com/api/v2/holidays?${params}`, {
      signal: combineAbortSignal(config?.signal, 10_000),
    });
    if (!res.ok) throw new Error(`Calendarific lookup failed (HTTP ${res.status}).`);

    const result = responseSchema.safeParse(await res.json());
    if (!result.success) throw new Error('Invalid holiday response from Calendarific.');

    const holidays = result.data.response.holidays;
    if (holidays.length === 0) return 'No public holidays found.';

    const lines = holidays.map((holiday) => `${holiday.date.iso} - ${holiday.name}`);
    return lines.join('\n');
  },
  {
    name: 'public_holidays',
    description: 'List public holidays when asked about a specific country and year.',
    schema: z.object({
      country: countryCode.describe('Two-letter ISO country code, e.g. IN'),
      year: z.int().min(1000).max(9999).describe('Four-digit year, e.g. 2026'),
    }),
  },
);
