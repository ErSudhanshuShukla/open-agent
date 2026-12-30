import { afterEach, describe, expect, it, vi } from 'vitest';
import countryFacts from './countryFacts.js';

interface MockOptions {
  country?: unknown;
  population?: unknown;
  gdp?: unknown;
  fail?: 'country' | 'population' | 'gdp';
}

function mockWorldBank(options: MockOptions = {}) {
  const countryResponse =
    options.country !== undefined
      ? options.country
      : [
          { page: 1 },
          [
            {
              name: 'India',
              capitalCity: 'New Delhi',
              region: { value: 'South Asia' },
              incomeLevel: { value: 'Lower middle income' },
            },
          ],
        ];

  const populationResponse =
    options.population !== undefined
      ? options.population
      : [{ page: 1 }, [{ value: 1_450_000_000, date: '2024' }]];

  const gdpResponse =
    options.gdp !== undefined ? options.gdp : [{ page: 1 }, [{ value: 3_910_000_000_000, date: '2024' }]];

  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);

    let type: 'country' | 'population' | 'gdp';

    if (url.includes('SP.POP.TOTL')) {
      type = 'population';
    } else if (url.includes('NY.GDP.MKTP.CD')) {
      type = 'gdp';
    } else {
      type = 'country';
    }

    if (options.fail === type) {
      return new Response('API failure', { status: 500 });
    }

    const response = {
      country: countryResponse,
      population: populationResponse,
      gdp: gdpResponse,
    }[type];

    return new Response(JSON.stringify(response), { status: 200 });
  });

  vi.stubGlobal('fetch', fetchMock);

  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('countryFacts tool', () => {
  it('returns country details with population and GDP', async () => {
    const fetchMock = mockWorldBank();

    const result = await countryFacts.invoke({ countryCode: 'IN' });

    expect(result).toContain('Country: India');
    expect(result).toContain('Capital: New Delhi');
    expect(result).toContain('Region: South Asia');
    expect(result).toContain('Income group: Lower middle income');
    expect(result).toContain('Population: 1.45 billion (2024)');
    expect(result).toContain('GDP (USD): $3.91 trillion (2024)');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('accepts lowercase country codes', async () => {
    const fetchMock = mockWorldBank();

    await countryFacts.invoke({ countryCode: 'in' });

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('/country/IN?'))).toBe(true);
  });

  it('throws an error when the country is not found', async () => {
    mockWorldBank({
      country: [
        {
          message: [
            {
              id: '120',
              key: 'Invalid value',
              value: 'The provided parameter value is not valid',
            },
          ],
        },
      ],
    });

    await expect(countryFacts.invoke({ countryCode: 'XX' })).rejects.toThrow('No country found for "XX".');
  });

  it('returns country details when population is unavailable', async () => {
    mockWorldBank({
      population: [{ page: 1 }, [{ value: null, date: '2024' }]],
    });

    const result = await countryFacts.invoke({ countryCode: 'IN' });

    expect(result).toContain('Country: India');
    expect(result).toContain('Population: not available');
    expect(result).toContain('GDP (USD): $3.91 trillion (2024)');
  });

  it('handles a null population row without losing country or GDP data', async () => {
    mockWorldBank({
      population: [{ page: 1 }, [null]],
    });

    const result = await countryFacts.invoke({ countryCode: 'IN' });

    expect(result).toContain('Country: India');
    expect(result).toContain('Population: not available');
    expect(result).toContain('GDP (USD): $3.91 trillion (2024)');
  });

  it('skips null rows and uses a later valid population row', async () => {
    mockWorldBank({
      population: [{ page: 1 }, [null, { value: 1_450_000_000, date: '2024' }]],
    });

    const result = await countryFacts.invoke({ countryCode: 'IN' });

    expect(result).toContain('Population: 1.45 billion (2024)');
  });

  it('returns country details when the population API fails', async () => {
    mockWorldBank({ fail: 'population' });

    const result = await countryFacts.invoke({ countryCode: 'IN' });

    expect(result).toContain('Country: India');
    expect(result).toContain('Population: not available');
    expect(result).toContain('GDP (USD): $3.91 trillion (2024)');
  });

  it('returns country details when the GDP API fails', async () => {
    mockWorldBank({ fail: 'gdp' });

    const result = await countryFacts.invoke({ countryCode: 'IN' });

    expect(result).toContain('Country: India');
    expect(result).toContain('Population: 1.45 billion (2024)');
    expect(result).toContain('GDP (USD): not available');
  });

  it('throws an error when the country API fails', async () => {
    mockWorldBank({ fail: 'country' });

    await expect(countryFacts.invoke({ countryCode: 'IN' })).rejects.toThrow(
      'World Bank API request failed: HTTP 500.',
    );
  });

  it('rejects country codes that are not two letters', async () => {
    const fetchMock = mockWorldBank();

    await expect(countryFacts.invoke({ countryCode: 'IND' })).rejects.toThrow();

    expect(fetchMock).not.toHaveBeenCalled();
  });
});
