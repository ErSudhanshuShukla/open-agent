import mongoose from 'mongoose';
import { afterEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from './app.js';
import type { RateLimitStore } from './middleware/apiRateLimit.middleware.js';

describe('HTTP foundation', () => {
  afterEach(vi.restoreAllMocks);

  it('returns 200 when MongoDB is connected', async () => {
    vi.spyOn(mongoose.connection, 'readyState', 'get').mockReturnValue(mongoose.STATES.connected);

    await request(createApp()).get('/api/health').expect(200, {
      success: true,
      message: 'Service is healthy',
      data: { status: 'ok' },
    });
  });

  it('returns 503 when MongoDB is disconnected', async () => {
    vi.spyOn(mongoose.connection, 'readyState', 'get').mockReturnValue(mongoose.STATES.disconnected);

    await request(createApp()).get('/api/health').expect(503, {
      success: false,
      message: 'Service is temporarily unavailable',
      error: { code: 'DATABASE_UNAVAILABLE', details: [] },
    });
  });

  it('returns the not-found error envelope', async () => {
    const response = await request(createApp()).get('/missing');

    expect(response.status).toBe(404);
    expect(response.body.success).toBe(false);
    expect(response.body.error.code).toBe('NOT_FOUND');
  });

  it('rate limits API routes but not the health check', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(mongoose.connection, 'readyState', 'get').mockReturnValue(mongoose.STATES.connected);
    const keys: string[] = [];
    const rateLimitStore: RateLimitStore = {
      increment: async (key) => {
        keys.push(key);
        return { count: 101, resetMs: 30_000 };
      },
    };
    const app = createApp({ rateLimitStore });

    await request(app).get('/api/health').expect(200);
    const response = await request(app).get('/api/tools');

    expect(response.status).toBe(429);
    expect(response.headers['retry-after']).toBe('30');
    expect(response.body.error.code).toBe('TOO_MANY_REQUESTS');
    expect(keys).toHaveLength(1);
    expect(keys[0]).toMatch(/^api:/);
  });

  it('rejects malformed JSON with the validation envelope', async () => {
    const response = await request(createApp())
      .post('/api/health')
      .set('Content-Type', 'application/json')
      .send('{"broken":');

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('returns a clear 413 envelope for oversized JSON bodies', async () => {
    const response = await request(createApp())
      .post('/api/health')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ value: 'a'.repeat(100 * 1024) }));

    expect(response.status).toBe(413);
    expect(response.body).toMatchObject({
      success: false,
      message: 'The request is too large. Choose a smaller attachment or shorten your message.',
      error: { code: 'PAYLOAD_TOO_LARGE' },
    });
  });
});

describe('trusted proxy policy', () => {
  afterEach(vi.restoreAllMocks);

  function countingStore(keys: string[]): RateLimitStore {
    const counts = new Map<string, number>();
    return {
      increment: async (key) => {
        keys.push(key);
        const count = (counts.get(key) ?? 0) + 1;
        counts.set(key, count);
        return { count, resetMs: 30_000 };
      },
    };
  }

  it('ignores spoofed forwarding headers when no proxy is trusted', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const keys: string[] = [];
    const app = createApp({ rateLimitStore: countingStore(keys), trustedProxies: false });

    await request(app).get('/api/tools').set('X-Forwarded-For', '1.1.1.1');
    await request(app).get('/api/tools').set('X-Forwarded-For', '2.2.2.2');

    expect(keys).toHaveLength(2);
    expect(keys[0]).toBe(keys[1]);
    expect(keys[0]).not.toContain('1.1.1.1');
  });

  it('uses the forwarded client IP only behind a trusted proxy', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const keys: string[] = [];
    const app = createApp({ rateLimitStore: countingStore(keys), trustedProxies: ['127.0.0.1', '::1'] });

    await request(app).get('/api/tools').set('X-Forwarded-For', '1.1.1.1');
    await request(app).get('/api/tools').set('X-Forwarded-For', '2.2.2.2');

    expect(keys).toEqual(['api:1.1.1.1', 'api:2.2.2.2']);
  });

  it('counts malformed JSON against the quota before parsing', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const keys: string[] = [];
    const app = createApp({ rateLimitStore: countingStore(keys) });

    await request(app)
      .post('/api/conversation')
      .set('Content-Type', 'application/json')
      .send('{"broken":');

    expect(keys[0]).toMatch(/^generation:/);
    expect(keys).toContainEqual(expect.stringMatching(/^api:/));
  });
});
