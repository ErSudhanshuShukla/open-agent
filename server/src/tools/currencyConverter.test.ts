import { afterEach, describe, expect, it, vi } from 'vitest';
import currencyConverter from './currencyConverter.js';

describe('currency converter', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('converts USD to INR', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          base: 'USD',
          quote: 'INR',
          rate: 83,
          date: '2026-12-19',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await currencyConverter.invoke({
      from: 'USD',
      to: 'INR',
      amount: 100,
    });

    expect(JSON.parse(result)).toEqual({
      from: 'USD',
      to: 'INR',
      amount: 100,
      exchangeRate: 83,
      rateDate: '2026-12-19',
      convertedAmount: 8300,
    });
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.frankfurter.dev/v2/rate/USD/INR',
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  it('throws an error for an unsupported currency pair', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 404 })));

    await expect(
      currencyConverter.invoke({ from: 'USD', to: 'XXX', amount: 100 }),
    ).rejects.toThrow('Unsupported currency pair: USD/XXX');
  });

  it('throws an error when the currency API returns another failing status', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 500 })));

    await expect(
      currencyConverter.invoke({ from: 'USD', to: 'INR', amount: 100 }),
    ).rejects.toThrow('Currency API failed: 500');
  });

  it('throws an error for malformed exchange rate data', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ base: 'USD', quote: 'INR', rate: '83', date: '2026-12-19' })),
      ),
    );

    await expect(
      currencyConverter.invoke({ from: 'USD', to: 'INR', amount: 100 }),
    ).rejects.toThrow('Invalid exchange rate response');
  });

  it('propagates a request timeout', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockRejectedValue(new DOMException('Request timed out', 'TimeoutError')),
    );

    await expect(
      currencyConverter.invoke({ from: 'USD', to: 'INR', amount: 100 }),
    ).rejects.toThrow('Request timed out');
  });
});
