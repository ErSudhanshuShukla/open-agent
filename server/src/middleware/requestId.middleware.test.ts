import express from 'express';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app.js';
import { AppError } from '../utils/AppError.js';
import { errorMiddleware } from './error.middleware.js';
import { createRequestId } from './requestId.middleware.js';

const SECRETS = ['test-password', 'test-cookie', 'test-bearer-token', 'test-api-key', 'test-query-code'];

function buildApp() {
  const app = express();
  app.use(createRequestId());
  app.use(express.json());
  app.post('/ok', (_req, res) => void res.json({ ok: true }));
  app.get('/crash', () => {
    throw new Error('test-api-key was rejected');
  });
  app.get('/denied', () => {
    throw new AppError(403, 'FORBIDDEN', 'No access');
  });
  app.use(errorMiddleware);
  return app;
}

describe('request IDs and JSON logs', () => {
  afterEach(vi.restoreAllMocks);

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
    expect(JSON.parse(line).durationMs).toBeGreaterThanOrEqual(0);
    SECRETS.forEach((secret) => expect(line).not.toContain(secret));
  });

  it('logs an unexpected error without its message and keeps the error envelope', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const response = await request(buildApp()).get('/crash').set('Authorization', 'Bearer test-bearer-token');

    expect(response.status).toBe(500);
    expect(response.body.error.code).toBe('INTERNAL_ERROR');
    await vi.waitFor(() => expect(log).toHaveBeenCalledTimes(1));
    const line = String(error.mock.calls[0][0]);
    expect(JSON.parse(line)).toMatchObject({
      level: 'error',
      event: 'error',
      requestId: response.headers['x-request-id'],
      errorName: 'Error',
    });
    SECRETS.forEach((secret) => expect(line).not.toContain(secret));
    expect(JSON.parse(String(log.mock.calls[0][0])).status).toBe(500);
  });

  it('logs the error code of an expected error as a warning', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await request(buildApp()).get('/denied').expect(403);

    expect(JSON.parse(String(error.mock.calls[0][0]))).toMatchObject({
      level: 'warn',
      errorName: 'AppError',
      errorCode: 'FORBIDDEN',
    });
  });

  it('adds X-Request-ID to every app response, including errors', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const response = await request(createApp()).get('/missing');

    expect(response.status).toBe(404);
    expect(response.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
    expect(response.body.error.code).toBe('NOT_FOUND');
  });
});