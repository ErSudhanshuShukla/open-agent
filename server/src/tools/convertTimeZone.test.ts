import { describe, expect, it } from 'vitest';
import convertTimeZone from './convertTimeZone.js';

describe('convert-time-zone tool', () => {
  it('converts an ISO instant to UTC', async () => {
    const result = await convertTimeZone.invoke({
      isoInstant: '2026-12-17T10:00:00Z',
      timeZone: 'UTC',
    });

    const parsed = JSON.parse(result);

    expect(parsed.timeZone).toBe('UTC');
    expect(parsed.localDateTime).toContain('10:00:00');
  });

  it('converts an ISO instant to a non-UTC timezone', async () => {
    const result = await convertTimeZone.invoke({
      isoInstant: '2026-12-17T10:00:00Z',
      timeZone: 'Asia/Kolkata',
    });

    const parsed = JSON.parse(result);

    expect(parsed.timeZone).toBe('Asia/Kolkata');
    expect(parsed.localDateTime).toContain('3:30:00');
  });

  it('throws for an invalid ISO instant', async () => {
    await expect(
      convertTimeZone.invoke({
        isoInstant: 'invalid-date',
        timeZone: 'UTC',
      }),
    ).rejects.toThrow();
  });

  it('throws when the timezone is invalid', async () => {
    await expect(
      convertTimeZone.invoke({
        isoInstant: '2026-12-17T10:00:00Z',
        timeZone: 'not/a-zone',
      }),
    ).rejects.toThrow();
  });

  it('rejects an instant without an explicit timezone offset', async () => {
    await expect(
      convertTimeZone.invoke({
        isoInstant: '2026-12-17T10:00:00',
        timeZone: 'UTC',
      }),
    ).rejects.toThrow();
  });

  it('rejects a raw offset as the timezone', async () => {
    await expect(
      convertTimeZone.invoke({
        isoInstant: '2026-12-17T10:00:00Z',
        timeZone: '+05:30',
      }),
    ).rejects.toThrow();
  });
});
