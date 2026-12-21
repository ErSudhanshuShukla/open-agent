import { randomUUID } from 'node:crypto';
import type { RequestHandler, Response } from 'express';

const SAFE_REQUEST_ID = /^[A-Za-z0-9._-]{8,64}$/;
const MAX_PATH_LENGTH = 200;

/** Writes one JSON object per line, so logs are easy to search. */
export function logJson(level: 'info' | 'warn' | 'error', fields: Record<string, unknown>) {
  const line = JSON.stringify({ level, time: new Date().toISOString(), ...fields });
  if (level === 'info') console.log(line);
  else console.error(line);
}

/** Request ID, method, path, status and duration, shared by request and error logs. */
export function requestLogFields(res: Response) {
  const context = res.locals.requestContext;
  if (!context) return { status: res.statusCode };
  const durationMs = Math.round(Number(process.hrtime.bigint() - context.startedAt) / 1e5) / 10;
  return {
    requestId: context.requestId,
    method: context.method,
    path: context.path,
    status: res.statusCode,
    durationMs,
  };
}

/** Gives every request an ID, returns it in X-Request-ID, and logs when the response finishes. */
export function createRequestId({ logRequests = true }: { logRequests?: boolean } = {}): RequestHandler {
  return (req, res, next) => {
    const incoming = req.get('x-request-id');
    const requestId = incoming && SAFE_REQUEST_ID.test(incoming) ? incoming : randomUUID();
    res.setHeader('X-Request-ID', requestId);
    res.locals.requestContext = {
      requestId,
      method: req.method,
      // The query string is left out because it can hold tokens or one-time codes.
      path: req.originalUrl.split('?')[0].slice(0, MAX_PATH_LENGTH),
      startedAt: process.hrtime.bigint(),
    };

    if (logRequests) {
      res.on('finish', () => logJson('info', { event: 'request', ...requestLogFields(res) }));
    }
    next();
  };
}
