import { tool } from 'langchain';
import { z } from 'zod';
import { combineAbortSignal, isCallerAbort } from '../utils/toolSignal.js';

const vcard = z.tuple([z.string(), z.array(z.array(z.unknown()))]);
const entity = z.object({ roles: z.array(z.string()).optional(), vcardArray: z.unknown() });

const record = z.object({
  events: z.array(z.object({ eventAction: z.string(), eventDate: z.string().optional() })).optional(),
  entities: z.array(entity).optional(),
  status: z.array(z.string()).optional(),
  nameservers: z.array(z.object({ ldhName: z.string().optional() })).optional(),
});

export default tool(
  async ({ domain }, config) => {
    const res = await fetch(`https://rdap.org/domain/${domain}`, {
      headers: {
        Accept: 'application/rdap+json, application/json',
        'User-Agent': 'QuietChat/1.0 (RDAP client)',
      },
      redirect: 'follow',
      signal: combineAbortSignal(config?.signal, 10_000),
    }).catch((cause: unknown) => {
      if (isCallerAbort(cause, config?.signal)) throw cause;
      throw new Error('Could not reach the RDAP service.', { cause });
    });

    if (res.status === 403) {
      throw new Error('RDAP denied access (HTTP 403). Registration status is unknown.');
    }
    if (res.status === 404) throw new Error(`No RDAP record found for ${domain}.`);
    if (res.status === 429) throw new Error('RDAP rate limit reached. Please try again later.');
    if (!res.ok) throw new Error(`RDAP lookup failed (HTTP ${res.status}).`);

    const result = record.safeParse(await res.json());
    if (!result.success) throw new Error('Invalid RDAP response.');
    const data = result.data;
    const date = (action: string) =>
      data.events?.find((event) => event.eventAction === action)?.eventDate?.slice(0, 10) || 'unknown';

    const registrar = data.entities?.find((entity) => entity.roles?.includes('registrar'));
    const card = vcard.safeParse(registrar?.vcardArray);
    const name = card.data?.[1].find(([key]) => key === 'fn')?.[3];
    const servers = data.nameservers
      ?.map((ns) => ns.ldhName?.toLowerCase())
      .filter(Boolean)
      .slice(0, 4);

    return [
      `Registration date: ${date('registration')}`,
      `Expiry date: ${date('expiration')}`,
      `Registrar: ${(typeof name === 'string' && name.trim()) || 'unknown'}`,
      `Status: ${data.status?.join(', ') || 'unknown'}`,
      `Nameservers: ${servers?.join(', ') || 'unknown'}`,
    ].join('\n');
  },
  {
    name: 'domain_lookup',
    description:
      'Look up RDAP records when asked about a domains registration, expiry, registrar, status or nameservers.',
    schema: z.object({
      domain: z
        .string()
        .trim()
        .toLowerCase()
        .max(253)
        .regex(z.regexes.hostname)
        .regex(/\.[a-z]{2,}$/)
        .describe('Domain name without a URL scheme, e.g. example.com'),
    }),
  },
);
