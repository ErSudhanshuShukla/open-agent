import { tool } from 'langchain';
import { z } from 'zod';
import { combineAbortSignal, isCallerAbort } from '../utils/toolSignal.js';

interface WikipediaEvent {
  year: number;
  text: string;
}

interface WikipediaResponse {
  events: WikipediaEvent[];
}

const TIMEOUT_MS = 10_000;

function isValidDate(month: number, day: number): boolean {
  // 2024 is a leap year, so February 29 is valid.
  const date = new Date(Date.UTC(2024, month - 1, day));

  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

export default tool(
  async function ({ month, day }, config) {
    // Validate the calendar date
    if (!isValidDate(month, day)) {
      throw new Error(`Invalid calendar date: ${month}/${day}.`);
    }

    // Build the Wikipedia API URL
    const formattedMonth = String(month).padStart(2, '0');
    const formattedDay = String(day).padStart(2, '0');

    const url = `https://en.wikipedia.org/api/rest_v1/feed/onthisday/events/${formattedMonth}/${formattedDay}`;

    // Fetch historical events from Wikipedia
    let response: Response;

    try {
      response = await fetch(url, {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'QuietChat/1.0 (class project)',
        },
        signal: combineAbortSignal(config?.signal, TIMEOUT_MS),
      });
    } catch (error) {
      if (isCallerAbort(error, config?.signal)) {
        throw error;
      }
      if (error instanceof Error && error.name === 'TimeoutError') {
        throw new Error('Wikipedia API request timed out.');
      }

      throw new Error(
        `Failed to fetch Wikipedia events: ${error instanceof Error ? error.message : 'Unknown error'}`,
      );
    }

    // Check the API response
    if (!response.ok) {
      throw new Error(`Wikipedia API request failed with status ${response.status}.`);
    }

    // Read the API response
    const data = (await response.json()) as WikipediaResponse;

    if (!Array.isArray(data.events)) {
      throw new Error('Invalid response received from Wikipedia API.');
    }

    // Sort newest first and keep only five events
    const events = [...data.events].sort((a, b) => b.year - a.year).slice(0, 5);

    if (events.length === 0) {
      return `No historical events found for ${formattedMonth}/${formattedDay}.`;
    }

    // Format the events
    return events.map(({ year, text }) => `${year}: ${text.slice(0, 200)}`).join('\n');
  },
  {
    name: 'on_this_day',
    description:
      'Retrieves historical events for a specific month and day. Use it when users ask what happened on a particular date. If the user says today, call the current_time tool first to determine the date.',
    schema: z.object({
      month: z.number().int().min(1).max(12).describe('Month number from 1 to 12, e.g. 1'),

      day: z.number().int().min(1).max(31).describe('Day of the month from 1 to 31, e.g. 26'),
    }),
  },
);
