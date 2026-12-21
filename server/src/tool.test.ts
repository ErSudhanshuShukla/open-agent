
import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from './app.js';
import { createAccessToken } from './utils/tokens.js';

describe('tools API', () => {
  it('returns 401 when the request has no access token', async () => {
    const response = await request(createApp()).get('/api/tools');

    expect(response.status).toBe(401);
    expect(response.body.success).toBe(false);
  });

  it('returns registered tools sorted alphabetically for an authenticated user', async () => {
    const token = createAccessToken('507f1f77bcf86cd799439011');

    const response = await request(createApp())
      .get('/api/tools')
      .set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
    expect(response.body.message).toBe('Tools retrieved');

    const returnedTools = response.body.data.tools;

    expect(returnedTools.length).toBeGreaterThan(0);
    expect(returnedTools).toEqual(
      [...returnedTools].sort((a, b) => a.name.localeCompare(b.name)),
    );

    for (const tool of returnedTools) {
      expect(Object.keys(tool).sort()).toEqual(['description', 'name']);
      expect(typeof tool.name).toBe('string');
      expect(typeof tool.description).toBe('string');
    }
  });
});
