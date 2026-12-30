import { lookup } from 'node:dns/promises';
import { request as httpRequest } from 'node:http';
import type { ClientRequest, IncomingMessage } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { BlockList, isIP } from 'node:net';
import type { LookupFunction, Socket } from 'node:net';
import { tool } from 'langchain';
import { z } from 'zod';
import { combineAbortSignal } from '../utils/toolSignal.js';

const MAX_TEXT_LENGTH = 4_000;
const MAX_TITLE_LENGTH = 200;
const MAX_BODY_BYTES = 500_000;
const MAX_REDIRECTS = 5;
const READABLE_TYPES = /text\/html|text\/plain|application\/xhtml\+xml/i;
const TIMEOUT_MESSAGE = 'Request timed out after 10 seconds.';
const MAX_CONCURRENT_READS = 5;
let activeReads = 0;

/** IANA special-purpose IPv4 ranges. Every address in these ranges is refused. */
const BLOCKED_IPV4 = new BlockList();
for (const [network, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const) {
  BLOCKED_IPV4.addSubnet(network, prefix, 'ipv4');
}

/** IPv6 is default-deny: only global unicast (2000::/3) is allowed, minus the special-purpose ranges inside it. */
const GLOBAL_IPV6 = new BlockList();
GLOBAL_IPV6.addSubnet('2000::', 3, 'ipv6');

const SPECIAL_IPV6 = new BlockList();
for (const [network, prefix] of [
  ['2001::', 23],
  ['2001:db8::', 32],
  ['2002::', 16],
  ['3fff::', 20],
] as const) {
  SPECIAL_IPV6.addSubnet(network, prefix, 'ipv6');
}

/** True unless the address is a public, globally routable one. Anything that is not an IP is refused. */
function isBlockedAddress(address: string): boolean {
  const version = isIP(address);
  if (version === 4) return BLOCKED_IPV4.check(address, 'ipv4');
  if (version === 6) return !GLOBAL_IPV6.check(address, 'ipv6') || SPECIAL_IPV6.check(address, 'ipv6');
  return true;
}

function isBlockedHost(host: string): boolean {
  if (isIP(host)) return isBlockedAddress(host);
  return !host.includes('.') || /\.(localhost|local|internal|localdomain)$/.test(host);
}

function normalizeHost(url: URL): string {
  return url.hostname
    .replace(/^\[|\]$/g, '')
    .replace(/\.$/, '')
    .toLowerCase();
}

/** Parses a URL and throws unless it is a public http(s) address. Also used for every redirect. */
function parseSafeUrl(raw: string, base?: string): URL {
  let url: URL;

  try {
    url = new URL(raw, base);
  } catch {
    throw new Error(`Invalid URL: ${raw}`);
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('Only http and https URLs are allowed.');
  }

  if (url.port) {
    const allowedPort = url.protocol === 'https:' ? '443' : '80';

    if (url.port !== allowedPort) {
      throw new Error(`Port ${url.port} is not allowed.`);
    }
  }

  if (url.username || url.password) {
    throw new Error('URLs with credentials are not allowed.');
  }

  if (isBlockedHost(normalizeHost(url))) {
    throw new Error(`Blocked: ${url.hostname} is a private or local destination.`);
  }

  return url;
}

/**
 * Connection-level guard. The socket calls this to resolve the hostname, so the address it connects to
 * is the one checked here. A second, separate lookup can never return a different answer.
 * This is application-level protection. In production, also restrict outbound traffic from the server to
 * public addresses with network-level egress rules (firewall, security group or outbound proxy).
 */
const safeLookup: LookupFunction = (hostname, options, callback) => {
  const host = hostname.toLowerCase();
  const fail = (message: string) => callback(new Error(message), []);

  lookup(hostname, { ...options, all: true }).then(
    (addresses) => {
      if (addresses.length === 0) return fail(`Could not resolve the host ${host}.`);
      if (addresses.some(({ address }) => isBlockedAddress(address))) {
        return fail(`Blocked: ${host} resolves to a private or local address.`);
      }
      if (options.all) return callback(null, addresses);
      return callback(null, addresses[0].address, addresses[0].family);
    },
    () => fail(`Could not resolve the host ${host}.`),
  );
};

/** Second check on the socket itself: if it connected to a private address, the request is destroyed. */
function guardSocket(req: ClientRequest, socket: Socket): void {
  socket.once('connect', () => {
    const address = socket.remoteAddress;
    if (!address || isBlockedAddress(address)) {
      req.destroy(
        new Error(`Blocked: connected to a private or local address${address ? ` (${address})` : ''}.`),
      );
    }
  });
}

/** Sends one GET request with the node http or https module. The same guard is used on every call. */
function requestPage(url: URL, signal: AbortSignal, callerSignal?: AbortSignal): Promise<IncomingMessage> {
  const send = (url.protocol === 'https:' ? httpsRequest : httpRequest) as typeof httpRequest;

  return new Promise((resolve, reject) => {
    const req = send(
      url,
      {
        method: 'GET',
        agent: false,
        lookup: safeLookup,
        signal,
        headers: { Accept: 'text/html,text/plain', 'User-Agent': 'open-agent-server/1.0' },
      },
      resolve,
    );
    req.on('error', (error) => {
      if (callerSignal?.aborted) reject(callerSignal.reason ?? error);
      else reject(signal.aborted ? new Error(TIMEOUT_MESSAGE) : error);
    });
    req.on('socket', (socket) => guardSocket(req, socket));
    req.end();
  });
}

/** Closes a response body that will not be read, so the connection is released. */
function discardBody(res: IncomingMessage): void {
  res.destroy();
}

/** Fetches a page and follows redirects by hand, so each destination is checked before it is requested. */
async function fetchPage(startUrl: string, signal: AbortSignal, callerSignal?: AbortSignal): Promise<IncomingMessage> {
  let current = parseSafeUrl(startUrl);

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    callerSignal?.throwIfAborted();
    const res = await requestPage(current, signal, callerSignal);
    const status = res.statusCode ?? 0;

    if (status >= 300 && status < 400) {
      discardBody(res);
      const location = res.headers.location;
      if (!location) throw new Error(`Redirect from ${current.href} had no Location header.`);
      current = parseSafeUrl(location, current.href);
      continue;
    }
    return res;
  }
  throw new Error('Too many redirects.');
}

/** Reads the body in chunks and stops once enough bytes have arrived, so a huge page is never downloaded in full. */
async function readBody(res: IncomingMessage, signal: AbortSignal, callerSignal?: AbortSignal): Promise<string> {
  const decoder = new TextDecoder();
  let text = '';
  let bytes = 0;

  try {
    for await (const chunk of res) {
      // Only the bytes still under the cap are decoded, so a large last chunk cannot go past the limit.
      const part = (chunk as Buffer).subarray(0, MAX_BODY_BYTES - bytes);
      bytes += part.byteLength;
      text += decoder.decode(part, { stream: true });
      if (bytes >= MAX_BODY_BYTES) break;
    }
  } catch (error) {
    if (callerSignal?.aborted) throw callerSignal.reason ?? error;
    if (signal.aborted) throw new Error(TIMEOUT_MESSAGE);
    throw error;
  } finally {
    res.destroy();
  }
  return text + decoder.decode();
}

function decodeEntities(text: string): string {
  return text
    .replace(/&#(\d+);/g, (_, code: string) => {
      const n = Number(code);
      return n <= 0x10ffff ? String.fromCodePoint(n) : ' ';
    })
    .replace(/&nbsp;/g, ' ')
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function collapseSpaces(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/** Index of the next closing tag such as "</script", or -1. One forward search, so it never rescans. */
function findClosingTag(html: string, name: string, from: number): number {
  const closing = new RegExp(`</${name}(?=[\\s/>])`, 'gi');
  closing.lastIndex = from;
  return closing.exec(html)?.index ?? -1;
}

/**
 * Extracts the title and readable text in one forward pass. Every step moves the position forward and
 * unterminated markup (comment, tag, script, quote) stops the scan, so a malformed page cannot be rescanned.
 */
function extractPage(html: string): { title: string; text: string } {
  let index = 0;
  let title = '';
  let titleChecked = false;
  let inHead = false;
  let ignoredTag: string | null = null;

  const textParts: string[] = [];
  const rawTextTags = new Set(['script', 'style']);
  const ignoredTags = new Set(['noscript', 'svg', 'template']);

  while (index < html.length) {
    if (html.startsWith('<!--', index)) {
      const end = html.indexOf('-->', index + 4);
      if (end === -1) break;

      index = end + 3;
      continue;
    }

    // Plain text, including a "<" that does not start a tag (for example "a < b").
    if (html[index] !== '<' || !/[a-zA-Z/!?]/.test(html[index + 1] ?? '')) {
      const end = html.indexOf('<', index + 1);
      const next = end === -1 ? html.length : end;

      if (!inHead && !ignoredTag) textParts.push(` ${html.slice(index, next)} `);

      index = next;
      continue;
    }

    // Find the closing > while respecting quoted attribute values (a quote only counts after "=").
    let end = index + 1;
    let quote = '';
    let previous = '';

    while (end < html.length) {
      const char = html[end];

      if (quote) {
        if (char === quote) quote = '';
      } else if ((char === '"' || char === "'") && previous === '=') {
        quote = char;
      } else if (char === '>') {
        break;
      }

      if (!/\s/.test(char)) previous = char;
      end++;
    }

    // Stop safely when markup is incomplete.
    if (end >= html.length) break;

    const match = html.slice(index, end + 1).match(/^<\s*(\/?)\s*([a-zA-Z][\w:-]*)/);
    index = end + 1;
    if (!match) continue;

    const closing = match[1] === '/';
    const name = match[2].toLowerCase();

    if (closing) {
      if (name === 'head') inHead = false;
      if (ignoredTag === name) ignoredTag = null;
      continue;
    }

    if (name === 'head') {
      inHead = true;
    } else if (name === 'body') {
      inHead = false;
    } else if (name === 'title' && !titleChecked) {
      // Only the first <title> is looked at. Without a closing tag there is no title and the page is kept.
      titleChecked = true;
      const close = findClosingTag(html, 'title', index);
      if (close !== -1) {
        title = collapseSpaces(decodeEntities(html.slice(index, close)));
        index = close;
      }
    } else if (rawTextTags.has(name)) {
      // Script and style contents are skipped as raw text, never parsed as tags.
      const close = findClosingTag(html, name, index);
      if (close === -1) break;
      index = close;
    } else if (!ignoredTag && ignoredTags.has(name)) {
      ignoredTag = name;
    }
  }

  return { title, text: collapseSpaces(decodeEntities(textParts.join(''))) };
}

/** Reads one public web page so the assistant can answer from its real content. */
export default tool(
  async ({ url }, config) => {
    // Refuse bad URLs first, so only requests that will really connect use up the budget below.
    parseSafeUrl(url);
    // Budget for outbound requests: extra calls fail fast instead of queuing without limit.
    if (activeReads >= MAX_CONCURRENT_READS) {
      throw new Error('Too many pages are being read right now. Try again in a moment.');
    }
    activeReads++;

    try {
      const callerSignal = config?.signal;
      const signal = combineAbortSignal(callerSignal, 10_000);
      const res = await fetchPage(url, signal, callerSignal);

      const status = res.statusCode ?? 0;
      if (status < 200 || status >= 300) {
        discardBody(res);
        throw new Error(`Could not read the page: request failed with status ${status}.`);
      }

      const contentType = res.headers['content-type'] ?? '';
      if (!READABLE_TYPES.test(contentType)) {
        discardBody(res);
        throw new Error(`Cannot read this page: unsupported content type "${contentType || 'unknown'}".`);
      }

      const { title, text } = extractPage(await readBody(res, signal, callerSignal));
      const capped = text.slice(0, MAX_TEXT_LENGTH).trim();
      const shortTitle = title.slice(0, MAX_TITLE_LENGTH).trim();

      return `Title: ${shortTitle || '(no title)'}\n\n${capped || '(no readable text)'}`;
    } finally {
      activeReads--;
    }
  },
  {
    name: 'read_url',
    description:
      'Fetches one public web page and returns its title and readable text (up to 4,000 characters); use it when the user shares a link and wants to know what the page says.',
    schema: z.object({
      url: z
        .string()
        .trim()
        .min(1)
        .describe('Public http or https page address. Example: "https://example.com/article"'),
    }),
  },
);
