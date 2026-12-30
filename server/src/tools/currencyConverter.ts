import { z } from 'zod';
import { tool } from 'langchain';

interface ExchangeRateResponse {
  base: string;
  quote: string;
  rate: number;
  date: string;
}


const currencySchema = z.object({
  from: z.string().regex(/^[A-Z]{3}$/).describe('Three-letter source currency code, e.g. USD'),
  to: z.string().regex(/^[A-Z]{3}$/).describe('Three-letter target currency code, e.g. INR'),
  amount: z.number().positive().finite().describe('Positive amount to convert, e.g. 100'),
});

export default tool(
  async ({ from, to, amount }) => {
    const response = await fetch(`https://api.frankfurter.dev/v2/rate/${from}/${to}`, { signal: AbortSignal.timeout(10_000) });

    if (!response.ok) {
      if (response.status === 404) {
        throw new Error(`Unsupported currency pair: ${from}/${to}`);
      }

      throw new Error(`Currency API failed: ${response.status}`);
    }

    const data: unknown = await response.json();

    if (typeof data !== 'object' || data === null) {
      throw new Error('Invalid exchange rate response');
    }

    if (!('base' in data) || !('quote' in data) || !('rate' in data) || !('date' in data)) {
      throw new Error('Invalid exchange rate response');
    }

    if (
      typeof data.base !== 'string' ||
      typeof data.quote !== 'string' ||
      typeof data.rate !== 'number' ||
      !Number.isFinite(data.rate) ||
      typeof data.date !== 'string'
    ) {
      throw new Error('Invalid exchange rate response');
    }

    const rateData = data as ExchangeRateResponse;

    const convertedAmount = amount * rateData.rate;

    return JSON.stringify({
      from,
      to,
      amount,
      exchangeRate: rateData.rate,
      rateDate: rateData.date,
      convertedAmount: Number(convertedAmount.toFixed(2)),
    });
  },
  {
    name: 'currency_converter',
    description:
      'Converts a monetary amount between currencies using an exchange rate. Use when the user asks to convert an amount from one currency to another.',
    schema: currencySchema,
  },
);
