import { tool } from 'langchain';
import { z } from 'zod';

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;
const MIN_YEAR = 1900;
const MAX_YEAR = 2100;

function parseUtcDate(value: string): Date {
  const match = DATE_PATTERN.exec(value);
  if (!match) {
    throw new Error(`Invalid date "${value}". Use YYYY-MM-DD format, e.g. 2026-01-26.`);
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  if (year < MIN_YEAR || year > MAX_YEAR) {
    throw new Error(`Date "${value}" is out of range. Use a date between 1900-01-01 and 2100-12-31.`);
  }

  const date = new Date(Date.UTC(year, month - 1, day));
 
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    throw new Error(`Invalid date "${value}": not a real calendar date.`);
  }

  return date;
}

function getWeekday(date: Date): string {
  return date.toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' });
}

function formatSpan(days: number): string {
  const weeks = Math.floor(days / 7);
  const remainder = days % 7;

  const dayText = days === 1 ? '1 day' : `${days} days`;
  const weekText = weeks === 1 ? '1 week' : `${weeks} weeks`;
  const remainderText = remainder === 1 ? '1 day' : `${remainder} days`;

  return `${dayText}, or ${weekText} and ${remainderText}`;
}


export default tool(
  ({ from, to }) => {
    const start = parseUtcDate(from);
    const end = parseUtcDate(to);

    const diffDays = (end.getTime() - start.getTime()) / MS_PER_DAY;
    const fromDay = getWeekday(start);
    const toDay = getWeekday(end);

    if (diffDays < 0) {
      return `${to} (${toDay}) is ${formatSpan(Math.abs(diffDays))} before ${from} (${fromDay}).`;
    }

    return `${from} (${fromDay}) to ${to} (${toDay}) is ${formatSpan(diffDays)}.`;
  },
  {
    name: 'date_difference',
    description:
      'Calculates the exact number of days between two calendar dates, the span in weeks and days, and the weekday of each date. Use it for date arithmetic or weekday questions.',
    schema: z.object({
      from: z
        .string()
        .describe('Start calendar date in YYYY-MM-DD format (1900-01-01 to 2100-12-31), e.g. 2026-01-26'),
      to: z
        .string()
        .describe('End calendar date in YYYY-MM-DD format (1900-01-01 to 2100-12-31), e.g. 2026-08-15'),
    }),
  },
);
