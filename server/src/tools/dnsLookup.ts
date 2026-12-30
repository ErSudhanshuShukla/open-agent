import { tool } from 'langchain';
import { z } from 'zod';
import { combineAbortSignal, isCallerAbort } from '../utils/toolSignal.js';

const DNS_API_URL = 'https://dns.google/resolve';
const FETCH_TIMEOUT = 10_000;

const dnsResponseSchema = z.object({
  Status: z.number(),
  Answer: z
    .array(
      z.object({
        data: z.string(),
        TTL: z.number(),
        type: z.number(),
      }),
    )
    .optional(),
});

const recordTypes = ['A', 'AAAA', 'CNAME', 'MX', 'NS', 'TXT'] as const;

function isValidDomain(domain: string): boolean {
  if (domain.length > 253) {
    return false;
  }

  const labels = domain.split('.');

  return labels.every(
    (label) => label.length >= 1 && label.length <= 63 && /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i.test(label),
  );
}

/** Looks up DNS records for a domain using Google Public DNS. */
export default tool(
  async ({ domain, type }, config) => {
    const normalizedDomain = domain.trim().toLowerCase();

    if (!isValidDomain(normalizedDomain)) {
      throw new Error('Invalid domain name.');
    }

    const url = new URL(DNS_API_URL);
    url.search = new URLSearchParams({
      name: normalizedDomain,
      type,
    }).toString();

    const signal = combineAbortSignal(config?.signal, FETCH_TIMEOUT);

    let response: Response;

    try {
      response = await fetch(url.toString(), { signal });
    } catch (error) {
      if (isCallerAbort(error, config?.signal)) {
        throw error;
      }

      if (signal.aborted || (error instanceof Error && error.name === 'TimeoutError')) {
        throw new Error('DNS lookup timed out after 10 seconds.', { cause: error });
      }

      throw new Error('Could not reach the DNS lookup service.', { cause: error });
    }

    if (!response.ok) {
      throw new Error(`DNS lookup failed (HTTP ${response.status}).`);
    }

    let data: unknown;

    try {
      data = await response.json();
    } catch (error) {
      if (isCallerAbort(error, config?.signal)) {
        throw error;
      }
      throw new Error('The DNS lookup service returned invalid JSON.', { cause: error });
    }

    const result = dnsResponseSchema.safeParse(data);

    if (!result.success) {
      throw new Error('The DNS lookup service returned an invalid response.');
    }

    if (result.data.Status === 3) {
      throw new Error(`The domain ${normalizedDomain} does not exist.`);
    }

    if (result.data.Status !== 0) {
      throw new Error(`DNS lookup failed with status ${result.data.Status}.`);
    }

    const records = result.data.Answer;

    if (!records || records.length === 0) {
      return `No ${type} records for ${normalizedDomain}.`;
    }

    const dnsRecordTypes: Record<number, string> = {
      1: 'A',
      2: 'NS',
      5: 'CNAME',
      15: 'MX',
      16: 'TXT',
      28: 'AAAA',
    };

    return records
      .slice(0, 10)
      .map(({ data: value, TTL, type: answerType }) => {
        const recordType = dnsRecordTypes[answerType] ?? `TYPE${answerType}`;

        return `${recordType} ${normalizedDomain}: ${value} (TTL ${TTL}s)`;
      })
      .join('\n');
  },
  {
    name: 'dns_lookup',
    description:
      'Looks up DNS records for a domain, including A, AAAA, CNAME, MX, NS and TXT records. Use when users ask to inspect domain DNS information.',
    schema: z.object({
      domain: z.string().trim().min(1).max(253).describe('Domain name to look up, e.g. google.com'),
      type: z.enum(recordTypes).describe('DNS record type to query, e.g. A, AAAA, MX, NS or TXT'),
    }),
  },
);
