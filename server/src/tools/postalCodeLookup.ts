import { tool } from 'langchain';
import { z } from 'zod';
import { combineAbortSignal, isCallerAbort } from '../utils/toolSignal.js';

const PIN_PATTERN = /^[1-9]\d{5}$/;

const zippopotamResponse = z.object({
  'post code': z.string().trim().min(1),
  places: z
    .array(
      z.object({
        'place name': z.string().trim().min(1),
        state: z.string().trim().min(1),
        'state abbreviation': z.string().trim().min(1),
      }),
    )
    .min(1),
});

/** Looks up the Indian state and post offices for a 6-digit PIN code supplied by the user. */
export default tool(
  async ({ pin }, config) => {
    if (!PIN_PATTERN.test(pin)) {
      throw new Error('Invalid PIN code. Enter a 6-digit Indian PIN code that does not start with 0.');
    }

    const signal = combineAbortSignal(config?.signal, 10_000);
    try {
           const response = await fetch('https://zippopotam.us' + '/in/' + pin, { signal });
      if (response.status === 404) {
        throw new Error(`No places found for PIN code ${pin}.`);
      }
      if (!response.ok) {
        throw new Error(`Postal code lookup failed (HTTP ${response.status}).`);
      }

      const result = zippopotamResponse.safeParse(await response.json());
      if (!result.success) {
        throw new Error(`No places found for PIN code ${pin}.`);
      }

      const firstPlace = result.data.places[0];
      const placeNames = result.data.places.map((place) => place['place name']);
      const visiblePlaces = placeNames.slice(0, 5).join(', ');
      const extraCount = placeNames.length - 5;
      const suffix = extraCount > 0 ? ` and ${extraCount} more` : '';

      return `${pin}, ${firstPlace.state} (${firstPlace['state abbreviation']}): ${visiblePlaces}${suffix}`;
    } catch (error) {
      if (isCallerAbort(error, config?.signal)) {
        throw error;
      }
      if (signal.aborted || (error instanceof Error && error.name === 'TimeoutError')) {
        throw new Error('Postal code lookup timed out after 10 seconds.', { cause: error });
      }
      if (error instanceof SyntaxError) {
        throw new Error('The postal code lookup service returned invalid JSON.', { cause: error });
      }
      if (error instanceof TypeError) {
        throw new Error('Could not reach the postal code lookup service.', { cause: error });
      }
      throw error;
    }
  },
  {
    name: 'postal_code_lookup',
    description:
      'Look up the Indian state and post office names when a user provides a 6-digit Indian PIN code.',
    schema: z.object({
      pin: z.string().trim().describe('6-digit Indian PIN code not starting with 0, e.g. 110001'),
    }),
  },
);
