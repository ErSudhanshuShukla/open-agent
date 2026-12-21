import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import postalCodeLookup from './postalCodeLookup.js';

describe('Postal code lookup tool', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('returns the state and up to 5 post offices with a count of remaining places', async () => {
    vi.mocked(fetch).mockResolvedValue(
      Response.json({
        'post code': '110001',
        country: 'India',
        'country abbreviation': 'IN',
        places: [
          { 'place name': 'Janpath', state: 'New Delhi', 'state abbreviation': 'DL' },
          { 'place name': 'Rail Bhawan', state: 'New Delhi', 'state abbreviation': 'DL' },
          { 'place name': 'Connaught Place', state: 'New Delhi', 'state abbreviation': 'DL' },
          { 'place name': 'Sansadiya Soudha', state: 'New Delhi', 'state abbreviation': 'DL' },
          { 'place name': 'Sectt North', state: 'New Delhi', 'state abbreviation': 'DL' },
          { 'place name': 'Bengali Market', state: 'New Delhi', 'state abbreviation': 'DL' },
          { 'place name': 'Krishi Bhawan', state: 'New Delhi', 'state abbreviation': 'DL' },
        ],
      }),
    );

    const result = await postalCodeLookup.invoke({ pin: '110001' });

    expect(result).toBe(
      '110001, New Delhi (DL): Janpath, Rail Bhawan, Connaught Place, Sansadiya Soudha, Sectt North and 2 more',
    );
       expect(fetch).toHaveBeenCalledWith('https://zippopotam.us' + '/in/110001', {
      signal: expect.any(AbortSignal),
    });
  });

  it('returns all post offices without a remainder count when there are 5 or fewer', async () => {
    vi.mocked(fetch).mockResolvedValue(
      Response.json({
        'post code': '201301',
        places: [
          { 'place name': 'Noida', state: 'Uttar Pradesh', 'state abbreviation': 'UP' },
          { 'place name': 'Sector 16 Noida', state: 'Uttar Pradesh', 'state abbreviation': 'UP' },
        ],
      }),
    );

    const result = await postalCodeLookup.invoke({ pin: '201301' });

    expect(result).toBe('201301, Uttar Pradesh (UP): Noida, Sector 16 Noida');
  });

  it.each(['', '010001', '12345', '1234567', '11000a'])(
    'rejects "%s" before calling fetch',
    async (pin) => {
      await expect(postalCodeLookup.invoke({ pin })).rejects.toThrow('Invalid PIN code');
      expect(fetch).not.toHaveBeenCalled();
    },
  );

  it('throws a specific error on 404', async () => {
    vi.mocked(fetch).mockResolvedValue(new Response(null, { status: 404 }));

    await expect(postalCodeLookup.invoke({ pin: '999999' })).rejects.toThrow(
      'No places found for PIN code 999999.',
    );
  });

  it('reports a non-404 HTTP error', async () => {
    vi.mocked(fetch).mockResolvedValue(new Response(null, { status: 503 }));

    await expect(postalCodeLookup.invoke({ pin: '110001' })).rejects.toThrow('HTTP 503');
  });

  it('rejects incomplete or empty place data', async () => {
    vi.mocked(fetch).mockResolvedValue(Response.json({ 'post code': '110001', places: [] }));

    await expect(postalCodeLookup.invoke({ pin: '110001' })).rejects.toThrow(
      'No places found for PIN code 110001.',
    );
  });

  it('reports invalid JSON', async () => {
    vi.mocked(fetch).mockResolvedValue(new Response('not JSON'));

    await expect(postalCodeLookup.invoke({ pin: '110001' })).rejects.toThrow('invalid JSON');
  });

  it('reports a network failure', async () => {
    vi.mocked(fetch).mockRejectedValue(new TypeError('fetch failed'));

    await expect(postalCodeLookup.invoke({ pin: '110001' })).rejects.toThrow('Could not reach');
  });

  it('sets a 10-second timeout and reports it clearly', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    vi.mocked(fetch).mockRejectedValue(new DOMException('Request timed out', 'TimeoutError'));

    await expect(postalCodeLookup.invoke({ pin: '110001' })).rejects.toThrow(
      'timed out after 10 seconds',
    );
    expect(timeout).toHaveBeenCalledWith(10_000);
  });
});
