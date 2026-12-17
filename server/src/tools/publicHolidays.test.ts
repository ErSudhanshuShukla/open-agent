import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import publicHolidays from './publicHolidays.js';

describe('public holidays tool', () => {
  const input = { country: 'IN', year: 2026 };

  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
    vi.stubEnv('CALENDARIFIC_API_KEY', 'test-key');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('requests national holidays and returns only dates and names', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    const holidays = [
      { date: { iso: '2026-01-26' }, name: 'Republic Day', description: 'Extra details' },
      { date: { iso: '2026-08-15' }, name: 'Independence Day' },
    ];
    vi.mocked(fetch).mockResolvedValue(Response.json({ meta: { code: 200 }, response: { holidays } }));

    const result = await publicHolidays.invoke({ country: 'in', year: 2026 });

    expect(result).toBe('2026-01-26 - Republic Day\n2026-08-15 - Independence Day');
    expect(fetch).toHaveBeenCalledWith(
      'https://calendarific.com/api/v2/holidays?api_key=test-key&country=IN&year=2026&type=national',
      { signal: expect.any(AbortSignal) },
    );
    expect(timeout).toHaveBeenCalledWith(10_000);
  });

  it('reports an empty holiday list', async () => {
    vi.mocked(fetch).mockResolvedValue(Response.json({ meta: { code: 200 }, response: { holidays: [] } }));

    await expect(publicHolidays.invoke(input)).resolves.toBe('No public holidays found.');
  });

  it.each([undefined, '  '])('reports a missing or blank API key (%s) before fetching', async (key) => {
    vi.stubEnv('CALENDARIFIC_API_KEY', key);

    await expect(publicHolidays.invoke(input)).rejects.toThrow('CALENDARIFIC_API_KEY');
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    { country: 'IND', year: 2026 },
    { country: 'ZZ', year: 2026 },
    { country: 'IN', year: 999 },
    { country: 'IN', year: 10000 },
    { country: 'IN', year: 2026.5 },
  ])('rejects invalid input $country / $year before fetching', async (invalidInput) => {
    await expect(publicHolidays.invoke(invalidInput)).rejects.toThrow();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('reports Calendarific HTTP errors', async () => {
    vi.mocked(fetch).mockResolvedValue(new Response(null, { status: 429 }));

    await expect(publicHolidays.invoke(input)).rejects.toThrow('HTTP 429');
  });

  it('rejects a holiday with an invalid date', async () => {
    const holidays = [{ date: { iso: '2026-02-30' }, name: 'Invalid date' }];
    vi.mocked(fetch).mockResolvedValue(Response.json({ meta: { code: 200 }, response: { holidays } }));

    await expect(publicHolidays.invoke(input)).rejects.toThrow('Invalid holiday response');
  });
});
