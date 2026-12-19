import { afterEach, describe, expect, it, vi } from 'vitest';
import dateDifference from './dateDifference.js';

describe('date_difference tool', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('calculates days, weeks, and weekdays for the example dates without network calls', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    const result = await dateDifference.invoke({
      from: '2026-01-26',
      to: '2026-08-15',
    });

    expect(result).toBe(
      '2026-01-26 (Monday) to 2026-08-15 (Saturday) is 201 days, or 28 weeks and 5 days.',
    );
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('handles leap years accurately', async () => {
    const result = await dateDifference.invoke({
      from: '2024-02-28',
      to: '2024-03-01',
    });

    expect(result).toBe(
      '2024-02-28 (Wednesday) to 2024-03-01 (Friday) is 2 days, or 0 weeks and 2 days.',
    );
  });

  it('returns 0 days when both dates are the same', async () => {
    const result = await dateDifference.invoke({
      from: '2026-05-10',
      to: '2026-05-10',
    });

    expect(result).toBe(
      '2026-05-10 (Sunday) to 2026-05-10 (Sunday) is 0 days, or 0 weeks and 0 days.',
    );
  });

  it('handles reversed dates when to is before from', async () => {
    const result = await dateDifference.invoke({
      from: '2026-08-15',
      to: '2026-01-26',
    });

    expect(result).toBe(
      '2026-01-26 (Monday) is 201 days, or 28 weeks and 5 days before 2026-08-15 (Saturday).',
    );
  });

  it('uses singular wording and ignores daylight-saving transitions', async () => {
    const result = await dateDifference.invoke({
      from: '2026-03-08',
      to: '2026-03-09',
    });

    expect(result).toBe(
      '2026-03-08 (Sunday) to 2026-03-09 (Monday) is 1 day, or 0 weeks and 1 day.',
    );
  });

  it('rejects impossible calendar dates', async () => {
    await expect(
      dateDifference.invoke({ from: '2026-02-30', to: '2026-03-01' }),
    ).rejects.toThrow('not a real calendar date');

    await expect(
      dateDifference.invoke({ from: '2026-13-01', to: '2026-12-31' }),
    ).rejects.toThrow('not a real calendar date');

    await expect(
      dateDifference.invoke({ from: '1900-02-29', to: '1900-03-01' }),
    ).rejects.toThrow('not a real calendar date');
  });

  it('rejects invalid formats and out-of-range years', async () => {
    await expect(
      dateDifference.invoke({ from: '26-01-2026', to: '2026-08-15' }),
    ).rejects.toThrow('YYYY-MM-DD');

    await expect(
      dateDifference.invoke({ from: '1899-12-31', to: '1900-01-01' }),
    ).rejects.toThrow('out of range');

    await expect(
      dateDifference.invoke({ from: '2100-12-31', to: '2101-01-01' }),
    ).rejects.toThrow('out of range');
  });
});
