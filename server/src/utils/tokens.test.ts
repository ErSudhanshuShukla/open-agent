
import { afterEach, describe, expect, it, vi } from 'vitest';
import jwt from 'jsonwebtoken';

function decodeToken(token: string): jwt.JwtPayload & { iat: number; exp: number } {
  const decoded = jwt.decode(token);

  if (!decoded || typeof decoded === 'string') {
    throw new Error('Expected a valid JWT payload');
  }

  if (typeof decoded.iat !== 'number' || typeof decoded.exp !== 'number') {
    throw new Error('Expected numeric iat and exp claims');
  }

  return { ...decoded, iat: decoded.iat, exp: decoded.exp };
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('token helpers', () => {
  it('creates an access token with the user ID and a 15-minute expiry', async () => {
    const { createAccessToken } = await import('./tokens.js');

    const token = createAccessToken('user-123');
    const decoded = decodeToken(token);

    expect(decoded.sub).toBe('user-123');
    expect(decoded.exp - decoded.iat).toBe(15 * 60);
  });

  it('creates refresh tokens with unique IDs and a 7-day expiry', async () => {
    const { createRefreshToken } = await import('./tokens.js');

    const firstToken = createRefreshToken('user-123');
    const secondToken = createRefreshToken('user-123');

    const first = decodeToken(firstToken);
    const second = decodeToken(secondToken);

    expect(first.sub).toBe('user-123');
    expect(second.sub).toBe('user-123');

    expect(first.jti).toBeTruthy();
    expect(second.jti).toBeTruthy();
    expect(first.jti).not.toBe(second.jti);

    expect(first.exp - first.iat).toBe(7 * 24 * 60 * 60);
    expect(second.exp - second.iat).toBe(7 * 24 * 60 * 60);
  });

  it('hashes refresh tokens consistently using SHA-256', async () => {
    const { hashRefreshToken } = await import('./tokens.js');

    const firstHash = hashRefreshToken('refresh-token-123');

    expect(firstHash).toBe(hashRefreshToken('refresh-token-123'));
    expect(firstHash).not.toBe(hashRefreshToken('refresh-token-456'));
    expect(firstHash).toMatch(/^[a-f0-9]{64}$/);
  });

  it('returns the expected refresh cookie settings', async () => {
    const { refreshCookieName, refreshCookieOptions } = await import('./tokens.js');

    expect(refreshCookieName).toBe('refresh_token');
    expect(refreshCookieOptions()).toEqual({
      httpOnly: true,
      sameSite: 'lax',
      secure: false,
      path: '/api/auth',
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });
  });

  it('sets the refresh cookie as secure in production', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('COHERE_API_KEY', 'test-cohere-api-key');

    vi.resetModules();

    const { refreshCookieOptions } = await import('./tokens.js');

    expect(refreshCookieOptions().secure).toBe(true);
  });
});
