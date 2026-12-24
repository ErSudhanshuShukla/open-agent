import { tool } from 'langchain';
import { z } from 'zod';

/** Converts an ISO-8601 instant into local date and time for an IANA time zone. */

const isoInstantSchema = z.string().refine((value) => {
  // Require a complete date-time with an explicit UTC offset.
  const isoRegex =
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

  if (!isoRegex.test(value)) return false;

  const [datePart, timePart] = value.split('T');
  const [year, month, day] = datePart.split('-').map(Number);

  const timeMatch = timePart.match(
    /^(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(Z|[+-]\d{2}:\d{2})$/,
  );

  if (!timeMatch) return false;

  const hour = Number(timeMatch[1]);
  const minute = Number(timeMatch[2]);
  const second = Number(timeMatch[3]);

  // Validate calendar date and time components.
  const leapYear =
    year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);

  const daysInMonth = [
    31,
    leapYear ? 29 : 28,
    31,
    30,
    31,
    30,
    31,
    31,
    30,
    31,
    30,
    31,
  ];

  if (
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > daysInMonth[month - 1] ||
    hour > 23 ||
    minute > 59 ||
    second > 59
  ) {
    return false;
  }

  // Validate the UTC offset when one is provided.
  const offset = timeMatch[4];

  if (offset !== 'Z') {
    const offsetHours = Number(offset.slice(1, 3));
    const offsetMinutes = Number(offset.slice(4, 6));

    if (offsetHours > 23 || offsetMinutes > 59) return false;
  }

  return Number.isFinite(Date.parse(value));
}, 'Must be a valid ISO-8601 date-time with an explicit UTC offset.');

export const timeZoneSchema = z.string().refine((timeZone) => {
  if (/^[+-]/.test(timeZone)) return false; // offsets are not IANA names

  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
    return true;
  } catch {
    return false;
  }
}, 'Must be a valid IANA time-zone identifier.');

export default tool(
  ({ isoInstant, timeZone }) => {
    const formatted = new Intl.DateTimeFormat('en-CA', {
      dateStyle: 'full',
      timeStyle: 'long',
      timeZone,
    }).format(new Date(isoInstant));

    return JSON.stringify({
      isoInstant,
      timeZone,
      localDateTime: formatted,
    });
  },
  {
    name: 'convert_time_zone',
    description:
      'Converts an ISO-8601 instant into local date and time in a specified IANA time zone. Use it to answer timezone conversion questions.',
    schema: z.object({
      isoInstant: isoInstantSchema.describe(
        'ISO-8601 instant with an explicit UTC offset, e.g. 2026-12-17T10:00:00Z',
      ),
      timeZone: timeZoneSchema.describe(
        'IANA time-zone identifier, e.g. Asia/Kolkata',
      ),
    }),
  },
);
