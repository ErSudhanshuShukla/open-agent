import { describe, expect, it } from 'vitest';
import currentTime from './currentTime.js';

describe('current-time tool', () => {
  it('returns a formatted value for an IANA time zone', async () => {
    const result = await currentTime.invoke({ timeZone: 'Asia/Tokyo' });
    const parsed: { timeZone: string; currentTime: string } = JSON.parse(result);

    expect(parsed.timeZone).toBe('Asia/Tokyo');
    expect(parsed.currentTime).toMatch(/\d{4}/);
  });

  it.each(['Invalid/Zone', '+05:30'])('rejects %s during input validation', async (timeZone) => {
    await expect(currentTime.invoke({ timeZone })).rejects.toThrow(
      'did not match expected schema',
    );
  });
});
