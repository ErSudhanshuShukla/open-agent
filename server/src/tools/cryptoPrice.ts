import { tool } from 'langchain';
import { z } from 'zod';
import { combineAbortSignal, isCallerAbort } from '../utils/toolSignal.js';

const COINGECKO_API_URL = 'https://api.coingecko.com/api/v3/simple/price';

const FETCH_TIMEOUT = 10_000;

const COIN_IDS: Record<string, string> = {
  BTC: 'bitcoin',
  ETH: 'ethereum',
  SOL: 'solana',
  BNB: 'binancecoin',
  XRP: 'ripple',
  ADA: 'cardano',
  DOGE: 'dogecoin',
  LTC: 'litecoin',
  DOT: 'polkadot',
  TRX: 'tron',
};

interface CoinPrice {
  inr: number;
  usd: number;
  inr_24h_change: number;
  usd_24h_change: number;
  last_updated_at: number;
}

async function fetchJson(url: string, callerSignal?: AbortSignal): Promise<unknown> {
  let response: Response;

  try {
    response = await fetch(url, {
      signal: combineAbortSignal(callerSignal, FETCH_TIMEOUT),
    });
  } catch (error) {
    if (isCallerAbort(error, callerSignal)) {
      throw error;
    }

    if (error instanceof Error && error.name === 'TimeoutError') {
      throw new Error('CoinGecko request timed out after 10 seconds.');
    }

    throw new Error('Unable to connect to CoinGecko.');
  }

  if (response.status === 429) {
    throw new Error('CoinGecko is busy. Please try again in a minute.');
  }

  if (!response.ok) {
    throw new Error(`CoinGecko returned an HTTP error (${response.status}).`);
  }

  try {
    return await response.json();
  } catch (error) {
    if (isCallerAbort(error, callerSignal)) {
      throw error;
    }
    throw new Error('CoinGecko returned an invalid response.');
  }
}

function isCoinPrice(value: unknown): value is CoinPrice {
  if (typeof value !== 'object' || value === null) {
    return false;
  }

  const price = value as Record<string, unknown>;

  return (
    typeof price.inr === 'number' &&
    Number.isFinite(price.inr) &&
    price.inr >= 0 &&
    typeof price.usd === 'number' &&
    Number.isFinite(price.usd) &&
    price.usd >= 0 &&
    typeof price.inr_24h_change === 'number' &&
    Number.isFinite(price.inr_24h_change) &&
    typeof price.usd_24h_change === 'number' &&
    Number.isFinite(price.usd_24h_change) &&
    typeof price.last_updated_at === 'number' &&
    Number.isInteger(price.last_updated_at) &&
    price.last_updated_at > 0 &&
    price.last_updated_at <= 8_640_000_000_000
  );
}

function buildCoinGeckoUrl(coinId: string): string {
  const url = new URL(COINGECKO_API_URL);

  url.search = new URLSearchParams({
    ids: coinId,
    vs_currencies: 'inr,usd',
    include_24hr_change: 'true',
    include_last_updated_at: 'true',
  }).toString();

  return url.toString();
}

function formatPrice(price: number, currency: 'INR' | 'USD'): string {
  const maximumFractionDigits = price < 1 ? 6 : 2;

  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits,
  }).format(price);
}

function formatChange(change: number): string {
  const sign = change >= 0 ? '+' : '−';
  return `${sign}${Math.abs(change).toFixed(2)}%`;
}

export default tool(
  async ({ symbol }, config) => {
    const coinId = COIN_IDS[symbol];

    const url = buildCoinGeckoUrl(coinId);

    const data = await fetchJson(url, config?.signal);

    if (typeof data !== 'object' || data === null) {
      throw new Error('CoinGecko returned unexpected data.');
    }

    const coinData = (data as Record<string, unknown>)[coinId];

    if (!isCoinPrice(coinData)) {
      throw new Error(`CoinGecko returned unexpected data for ${symbol}.`);
    }

    const updatedAt = new Date(coinData.last_updated_at * 1000).toISOString();

    return [
      `Coin: ${symbol} (${coinId})`,
      `INR Price: ${formatPrice(coinData.inr, 'INR')}`,
      `USD Price: ${formatPrice(coinData.usd, 'USD')}`,
      `24-hour change: ${formatChange(coinData.inr_24h_change)} (INR) | ${formatChange(coinData.usd_24h_change)} (USD)`,
      `Last updated (UTC): ${updatedAt}`,
      'Data from CoinGecko',
    ].join('\n');
  },
  {
    name: 'crypto_price',
    description:
      'Gets the current cryptocurrency price in Indian rupees and US dollars, including its 24-hour percentage change. Use this tool when users ask for the current price of a supported cryptocurrency.',
    schema: z.object({
      symbol: z
        .string()
        .trim()
        .transform((value) => value.toUpperCase())
        .pipe(z.enum(['BTC', 'ETH', 'SOL', 'BNB', 'XRP', 'ADA', 'DOGE', 'LTC', 'DOT', 'TRX']))
        .describe('Supported cryptocurrency symbol, uppercase or lowercase, e.g. BTC'),
    }),
  },
);
