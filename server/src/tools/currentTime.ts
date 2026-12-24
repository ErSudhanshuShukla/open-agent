import { tool } from 'langchain';
import { z } from 'zod';
import { timeZoneSchema } from './convertTimeZone.js';

/** Returns the current date and time for an IANA time zone. */
export default tool(
  ({ timeZone }) => {
    const formatted = new Intl.DateTimeFormat('en-CA', {
      dateStyle: 'full',
      timeStyle: 'long',
      timeZone,
    }).format(new Date());
    return JSON.stringify({ timeZone, currentTime: formatted });
  },
  {
    name: 'current_time',
    description: 'Returns the current date and time in a time zone; use it for questions about local time.',
    schema: z.object({
      timeZone: timeZoneSchema.describe('IANA time-zone identifier, e.g. Asia/Tokyo'),
    }),
  },
);
