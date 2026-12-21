import express from 'express';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app.js';
import { AppError } from '../utils/AppError.js';
import { errorMiddleware } from './error.middleware.js';
import { createRequestId } from './requestId.middleware.js';

const SECRETS = ['test-password', 'test-cookie', 'test-bearer-token', 'test-api-key', 'test-query-code'];

function buildApp(
  middleware: typeof createRequestId = createRequestId,
  handler: typeof errorMiddleware = errorMiddleware,
) {
  const app = express();
  app.use(middleware());
  app.use(express.json());
  app.post('/ok', (_req, res) => void res.json({ ok: true }));
  app.get('/crash', () => {
    throw new Error('test-api-key was rejected');
  });
  app.get('/denied', () => {
    throw new AppError(403, 'FORBIDDEN', 'No access');
  });
  app.use(handler);
  return app;
}

/** The exact fields every request log and error log must have. */
const CONTEXT_FIELDS = ['durationMs', 'event', 'level', 'method', 'path', 'requestId', 'status', 'time'];

describe('request IDs and JSON logs', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('creates a request ID and returns it in X-Request-ID', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);

    const response = await request(buildApp()).post('/ok');

    expect(response.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('reuses a safe incoming request ID', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);

    const response = await request(buildApp()).post('/ok').set('X-Request-ID', 'client-id_123.abc');

    expect(response.headers['x-request-id']).toBe('client-id_123.abc');
  });

  it.each(['short', 'has spaces in it', 'bad<script>id', 'x'.repeat(65)])(
    'replaces the unsafe incoming request ID %s',
    async (id) => {
      vi.spyOn(console, 'log').mockImplementation(() => undefined);

      const response = await request(buildApp()).post('/ok').set('X-Request-ID', id);

      expect(response.headers['x-request-id']).not.toBe(id);
      expect(response.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
    },
  );

  it('logs one JSON line per request without secrets', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);

    const response = await request(buildApp())
      .post('/ok?code=test-query-code')
      .set('Authorization', 'Bearer test-bearer-token')
      .set('Cookie', 'session=test-cookie')
      .send({ password: 'test-password' });

    await vi.waitFor(() => expect(log).toHaveBeenCalledTimes(1));
    const line = String(log.mock.calls[0][0]);
    expect(line).not.toContain('\n');
    expect(JSON.parse(line)).toMatchObject({
      level: 'info',
      event: 'request',
      requestId: response.headers['x-request-id'],
      method: 'POST',
      path: '/ok',
      status: 200,
    });
    expect(Object.keys(JSON.parse(line)).sort()).toEqual(CONTEXT_FIELDS);
    expect(JSON.parse(line).durationMs).toBeGreaterThanOrEqual(0);
    SECRETS.forEach((secret) => expect(line).not.toContain(secret));
  });

  it('logs an unexpected error with the full request context and without secrets', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'log').mockImplementation(() => undefined);

    const response = await request(buildApp())
      .get('/crash?code=test-query-code')
      .set('Authorization', 'Bearer test-bearer-token');

    expect(response.status).toBe(500);
    expect(response.body.error.code).toBe('INTERNAL_ERROR');
    await vi.waitFor(() => expect(error).toHaveBeenCalledTimes(1));
    const line = String(error.mock.calls[0][0]);
    const entry = JSON.parse(line);
    expect(entry).toMatchObject({
      level: 'error',
      event: 'error',
      requestId: response.headers['x-request-id'],
      method: 'GET',
      path: '/crash',
      status: 500,
      errorName: 'Error',
    });
    expect(Object.keys(entry).sort()).toEqual([...CONTEXT_FIELDS, 'errorName'].sort());
    expect(entry.durationMs).toBeGreaterThanOrEqual(0);
    expect(line).not.toContain('\n');
    SECRETS.forEach((secret) => expect(line).not.toContain(secret));
  });

  it('logs the status and code of an expected error as a warning', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await request(buildApp()).get('/denied').expect(403);

    await vi.waitFor(() => expect(error).toHaveBeenCalledTimes(1));
    expect(JSON.parse(String(error.mock.calls[0][0]))).toMatchObject({
      level: 'warn',
      method: 'GET',
      path: '/denied',
      status: 403,
      errorName: 'AppError',
      errorCode: 'FORBIDDEN',
    });
  });

  it('never logs a stack or the error message, even in development', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.resetModules();
    const { createRequestId: freshRequestId } = await import('./requestId.middleware.js');
    const { errorMiddleware: freshErrorMiddleware } = await import('./error.middleware.js');
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'log').mockImplementation(() => undefined);

    await request(buildApp(freshRequestId, freshErrorMiddleware)).get('/crash').expect(500);

    await vi.waitFor(() => expect(error).toHaveBeenCalledTimes(1));
    const line = String(error.mock.calls[0][0]);
    expect(JSON.parse(line)).not.toHaveProperty('stack');
    expect(line).not.toMatch(/\bat\s/);
    expect(line).not.toContain('rejected');
    SECRETS.forEach((secret) => expect(line).not.toContain(secret));
  });

  it('adds X-Request-ID to every app response, including errors', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const response = await request(createApp()).get('/missing');

    expect(response.status).toBe(404);
    expect(response.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
    expect(response.body.error.code).toBe('NOT_FOUND');
  });
});