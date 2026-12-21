import { randomUUID } from 'node:crypto';
import type { RequestHandler } from 'express';

const SAFE_REQUEST_ID = /^[A-Za-z0-9._-]{8,64}$/;
const MAX_PATH_LENGTH = 200;

/** Writes one JSON object per line, so logs are easy to search. */
export function logJson(level: 'info' | 'warn' | 'error', fields: Record<string, unknown>) {
  const line = JSON.stringify({ level, time: new Date().toISOString(), ...fields });
  if (level === 'info') console.log(line);
  else console.error(line);
}

/** Gives every request an ID, returns it in X-Request-ID, and logs when the response finishes. */
export function createRequestId({ logRequests = true }: { logRequests?: boolean } = {}): RequestHandler {
  return (req, res, next) => {
    const incoming = req.get('x-request-id');
    const requestId = incoming && SAFE_REQUEST_ID.test(incoming) ? incoming : randomUUID();
    res.locals.requestId = requestId;
    res.setHeader('X-Request-ID', requestId);

    if (logRequests) {
      const startedAt = process.hrtime.bigint();
      // The query string is left out because it can hold tokens or one-time codes.
      const path = req.originalUrl.split('?')[0].slice(0, MAX_PATH_LENGTH);
      res.on('finish', () => {
        const durationMs = Math.round(Number(process.hrtime.bigint() - startedAt) / 1e5) / 10;
        logJson('info', {
          event: 'request',
          requestId,
          method: req.method,
          path,
          status: res.statusCode,
          durationMs,
        });
      });
    }
    next();
  };
}
