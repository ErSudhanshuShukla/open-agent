import { tool } from 'langchain';
import { z } from 'zod';
import { combineAbortSignal, isCallerAbort } from '../utils/toolSignal.js';

const IFSC_PATTERN = /^[A-Z]{4}0[A-Z0-9]{6}$/;

const ifscResponse = z.object({
  BANK: z.string().trim().min(1),
  BRANCH: z.string().trim().nullish(),
  CITY: z.string().trim().nullish(),
  STATE: z.string().trim().nullish(),
});

/** Looks up the bank, branch, city, and state for an Indian IFSC code. */
export default tool(
  async ({ ifsc }, config) => {
    const code = ifsc.trim().toUpperCase();
    if (!IFSC_PATTERN.test(code)) {
      throw new Error('Invalid IFSC code. Enter 11 characters, e.g. HDFC0000001.');
    }

    const signal = combineAbortSignal(config?.signal, 10_000);
    try {
      const response = await fetch(`https://ifsc.razorpay.com/${code}`, { signal });
      if (response.status === 404) {
        throw new Error(`No bank branch found for IFSC ${code}.`);
      }
      if (!response.ok) {
        throw new Error(`IFSC lookup failed (HTTP ${response.status}).`);
      }

      const result = ifscResponse.safeParse(await response.json());
      if (!result.success) {
        throw new Error('The IFSC lookup service returned incomplete data.');
      }

      const { BANK, BRANCH, CITY, STATE } = result.data;
      const place = [BANK, BRANCH || 'Unknown branch', CITY || 'Unknown city', STATE || 'Unknown state'];
      return `${place.join(', ')} (${code})`;
    } catch (error) {
      if (isCallerAbort(error, config?.signal)) {
        throw error;
      }
      if (signal.aborted || (error instanceof Error && error.name === 'TimeoutError')) {
        throw new Error('IFSC lookup timed out after 10 seconds.', { cause: error });
      }
      if (error instanceof SyntaxError) {
        throw new Error('The IFSC lookup service returned invalid JSON.', { cause: error });
      }
      if (error instanceof TypeError) {
        throw new Error('Could not reach the IFSC lookup service.', { cause: error });
      }
      throw error;
    }
  },
  {
    name: 'ifsc_lookup',
    description:
      'Look up the bank name, branch, city, and state when a user provides an Indian bank IFSC code. ' +
      'Returns one line; reply with that line as is, without extra formatting or explanation. ' +
      'If it fails, reply with only the error message, e.g. No bank branch found for IFSC HDFC0000001.',
    schema: z.object({
      ifsc: z.string().describe('11-character Indian bank IFSC code, e.g. HDFC0000001'),
    }),
  },
);
