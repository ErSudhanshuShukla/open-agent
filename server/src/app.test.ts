import mongoose from 'mongoose';
import { afterEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from './app.js';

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

  it('rejects malformed JSON with the validation envelope', async () => {
    const response = await request(createApp())
      .post('/api/health')
      .set('Content-Type', 'application/json')
      .send('{"broken":');

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });
});
