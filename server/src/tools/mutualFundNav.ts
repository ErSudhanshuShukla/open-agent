
import { tool } from 'langchain';
import { z } from 'zod';
import { combineAbortSignal, isCallerAbort } from '../utils/toolSignal.js';

const BASE_URL = 'https://api.mfapi.in/mf';
const FETCH_TIMEOUT = 10_000;

// Search API response validation
const searchResponseSchema = z.array(
  z.object({
    schemeCode: z.number().int().positive(),
    schemeName: z.string().min(1),
  }),
);

// Latest NAV API response validation
const navResponseSchema = z.object({
  meta: z.object({
    scheme_name: z.string().min(1),
    fund_house: z.string().min(1),
    scheme_category: z.string().min(1),
  }),
  data: z.array(
    z.object({
      date: z.string().regex(/^\d{2}-\d{2}-\d{4}$/),
      nav: z.string().refine(
        (value) =>
          value.trim() !== '' &&
          Number.isFinite(Number(value)) &&
          Number(value) > 0,
      ),
    }),
  ).min(1),
});

// Reusable API fetch function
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
      throw new Error(
        'Mutual fund API request timed out after 10 seconds.',
      );
    }

    throw new Error('Unable to connect to the mutual fund API.');
  }

  if (!response.ok) {
    throw new Error(
      `Mutual fund API returned an HTTP error (${response.status}).`,
    );
  }

  try {
    return await response.json();
  } catch (error) {
    if (isCallerAbort(error, callerSignal)) {
      throw error;
    }

    if (error instanceof Error && error.name === 'TimeoutError') {
      throw new Error(
        'Mutual fund API request timed out after 10 seconds.',
      );
    }

    throw new Error('Mutual fund API returned invalid JSON.');
  }
}

// Mutual fund NAV tool
export default tool(
  async ({ schemeName }, config) => {
    // Step 1: Search mutual fund schemes
    const searchUrl =
      `${BASE_URL}/search?q=${encodeURIComponent(schemeName)}`;

    const searchData = await fetchJson(searchUrl, config?.signal);

    const searchResult = searchResponseSchema.safeParse(searchData);

    if (!searchResult.success) {
      throw new Error(
        'Mutual fund API returned unexpected search data.',
      );
    }

    const schemes = searchResult.data;

    // Step 2: Select the first matching scheme
    const bestMatch = schemes[0];

    if (!bestMatch) {
      throw new Error(
        `No mutual fund found for "${schemeName}".`,
      );
    }

    // Step 3: Fetch latest NAV
    config?.signal?.throwIfAborted();
    const navUrl =
      `${BASE_URL}/${bestMatch.schemeCode}/latest`;

    const navData = await fetchJson(navUrl, config?.signal);

    const navResult = navResponseSchema.safeParse(navData);

    if (!navResult.success) {
      throw new Error(
        'Mutual fund API returned unexpected NAV data.',
      );
    }

    const { meta, data } = navResult.data;
    const latestNav = data[0];

    if (!latestNav) {
      throw new Error('Latest NAV data is unavailable.');
    }

    // Step 4: Get up to four alternative schemes
    const alternatives = schemes
      .slice(1, 5)
      .map((scheme) => scheme.schemeName);

    // Step 5: Return required information to the AI model
    return JSON.stringify({
      schemeName: meta.scheme_name,
      fundHouse: meta.fund_house,
      category: meta.scheme_category,
      nav: Number(latestNav.nav),
      currency: 'INR',
      date: latestNav.date,
      alternatives,
    });
  },
  {
    name: 'mutual_fund_nav',

    description:
      'Gets the latest NAV of Indian mutual fund schemes. Use this tool when users ask about the current NAV of a mutual fund by name.',

    schema: z.object({
      schemeName: z
        .string()
        .trim()
        .min(3, 'Scheme name must contain at least 3 characters.')
        .max(100, 'Scheme name cannot exceed 100 characters.')
        .describe(
          'Indian mutual fund scheme name, e.g. Parag Parikh Flexi Cap Fund',
        ),
    }),
  },
);
