import { EventEmitter } from 'node:events';
import type { ClientRequest } from 'node:http';
import https from 'node:https';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from './app.js';
import { UserModel } from './models/user.model.js';
import { createAccessToken } from './utils/tokens.js';

vi.mock('./config/env.js', async (importOriginal) => {
  const { config } = await importOriginal<typeof import('./config/env.js')>();
  return {
    config: {
      ...config,
      googleOAuth: Object.freeze({
        clientID: 'test-client-id',
        clientSecret: 'test-client-secret',
        callbackURL: 'http://localhost:5173/api/auth/google/callback',
      }),
    },
  };
});

const app = createApp();
let mongo: MongoMemoryServer;

function cookieFrom(
  response: { headers: Record<string, string | string[] | undefined> },
  name = 'refresh_token',
): string {
  const header = response.headers['set-cookie'];
  const cookie = (Array.isArray(header) ? header : [header])
    .find((value) => value?.startsWith(`${name}=`))
    ?.split(';')[0];
  if (!cookie) throw new Error(`Expected the ${name} cookie`);
  return cookie;
}

function mockGoogleProfile(profile: { sub: string; email: string; email_verified: boolean; name: string }) {
  const exchange = vi.fn<(body: string) => void>();
  const transport = vi.spyOn(https, 'request').mockImplementation((options) => {
    if (typeof options !== 'object' || !('method' in options)) throw new Error('Unexpected Google request');
    const body =
      options.method === 'POST'
        ? { access_token: 'test-google-access-token', token_type: 'Bearer' }
        : profile;
    const outgoing = Object.assign(new EventEmitter(), {
      write: exchange,
      end() {
        queueMicrotask(() => {
          const incoming = Object.assign(new EventEmitter(), { statusCode: 200 });
          outgoing.emit('response', incoming);
          incoming.emit('data', JSON.stringify(body));
          incoming.emit('end');
        });
      },
    });
    return outgoing as unknown as ClientRequest;
  });
  return { exchange, transport };
}

async function beginGoogleLogin(googleApp: typeof app) {
  const start = await request(googleApp).get('/api/auth/google').expect(302);
  const authorize = new URL(start.headers.location);
  const state = authorize.searchParams.get('state');
  const cookie = cookieFrom(start, 'google_oauth_state');
  const callback = `/api/auth/google/callback?code=test-code&state=${state}`;
  return { start, authorize, state, cookie, callback };
}

async function finishGoogleLogin(googleApp: typeof app) {
  const { callback, cookie } = await beginGoogleLogin(googleApp);
  return request(googleApp).get(callback).set('Cookie', cookie);
}

async function currentUserFromGoogle(googleApp: typeof app, cookie: string) {
  const refresh = await request(googleApp).post('/api/auth/refresh').set('Cookie', cookie).expect(200);
  return request(googleApp)
    .get('/api/auth/me')
    .set('Authorization', `Bearer ${refresh.body.data.accessToken}`)
    .expect(200);
}

describe('authentication API', () => {
  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await UserModel.deleteMany({});
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongo.stop();
  });

  it('registers without returning password hashes and sets an httpOnly cookie', async () => {
    const response = await request(app).post('/api/auth/register').send({
      name: 'Student',
      email: 'student@example.com',
      password: 'valid-pass-123',
    });

    expect(response.status).toBe(201);
    expect(response.body.data.user).toEqual({
      id: expect.any(String),
      name: 'Student',
      email: 'student@example.com',
    });
    expect(response.body.data).not.toHaveProperty('passwordHash');
    expect(response.headers['set-cookie'][0]).toMatch(/HttpOnly/i);
  });

  it('rejects duplicate email and short passwords with stable errors', async () => {
    const body = { name: 'Student', email: 'dup@example.com', password: 'valid-pass-123' };
    await request(app).post('/api/auth/register').send(body);

    const duplicate = await request(app).post('/api/auth/register').send(body);
    const short = await request(app)
      .post('/api/auth/register')
      .send({ ...body, email: 'new@example.com', password: 'short' });

    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe('EMAIL_TAKEN');
    expect(short.status).toBe(400);
    expect(short.body.error.details).toContainEqual({
      field: 'password',
      message: 'Password must be 8–72 characters',
    });
  });

  it('returns the same credentials error for unknown email and wrong password', async () => {
    await request(app).post('/api/auth/register').send({
      name: 'Student',
      email: 'known@example.com',
      password: 'valid-pass-123',
    });
    const success = await request(app).post('/api/auth/login').send({
      email: 'known@example.com',
      password: 'valid-pass-123',
    });
    const wrongPassword = await request(app).post('/api/auth/login').send({
      email: 'known@example.com',
      password: 'incorrect-pass',
    });
    const unknownEmail = await request(app).post('/api/auth/login').send({
      email: 'unknown@example.com',
      password: 'incorrect-pass',
    });

    expect(success.status).toBe(200);
    expect(success.body.data.accessToken).toEqual(expect.any(String));
    expect(wrongPassword.status).toBe(401);
    expect(unknownEmail.status).toBe(401);
    expect(wrongPassword.body.error.code).toBe('INVALID_CREDENTIALS');
    expect(unknownEmail.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  it('binds the callback to the browser and exchanges the code only with matching state', async () => {
    const googleApp = createApp();
    const { exchange, transport } = mockGoogleProfile({
      sub: 'google-subject-1',
      email: 'google.student@example.com',
      email_verified: true,
      name: 'Google Student',
    });
    const { start, authorize, state, callback, cookie } = await beginGoogleLogin(googleApp);
    expect(authorize.origin).toBe('https://accounts.google.com');
    expect(authorize.searchParams.get('client_id')).toBe('test-client-id');
    expect(authorize.searchParams.get('redirect_uri')).toBe('http://localhost:5173/api/auth/google/callback');
    expect(authorize.searchParams.has('client_secret')).toBe(false);
    expect(state).toMatch(/^[a-f0-9]{64}$/);
    expect(start.headers['set-cookie'][0]).toMatch(/HttpOnly; SameSite=Lax/);
    await request(googleApp).get(callback).expect(302).expect('Location', '/login?google=failed');
    await request(googleApp)
      .get(callback)
      .set('Cookie', `google_oauth_state=${'f'.repeat(64)}`)
      .expect(302)
      .expect('Location', '/login?google=failed');
    expect(transport).not.toHaveBeenCalled();

    const loggedIn = await request(googleApp)
      .get(callback)
      .set('Cookie', cookie)
      .expect(302)
      .expect('Location', '/chats');
    expect(cookieFrom(loggedIn, 'google_oauth_state')).toBe('google_oauth_state=');
    const sent = new URLSearchParams(exchange.mock.calls[0]?.[0]);
    expect(sent.get('client_secret')).toBe('test-client-secret');
    expect(sent.get('code')).toBe('test-code');
    expect(transport).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        method: 'GET',
        path: '/oauth2/v3/userinfo',
        headers: expect.objectContaining({ Authorization: 'Bearer test-google-access-token' }),
      }),
    );
    const profile = await currentUserFromGoogle(googleApp, cookieFrom(loggedIn));
    expect(profile.body.data.user).toMatchObject({
      name: 'Google Student',
      email: 'google.student@example.com',
    });
    const repeated = await finishGoogleLogin(googleApp);
    const repeatedProfile = await currentUserFromGoogle(googleApp, cookieFrom(repeated));
    expect(repeatedProfile.body.data.user.id).toBe(profile.body.data.user.id);
    expect(await UserModel.countDocuments({ email: 'google.student@example.com' })).toBe(1);
  });

  it('links a verified Google email to an existing account and keeps password login working', async () => {
    const accountApp = createApp();
    const registration = await request(accountApp).post('/api/auth/register').send({
      name: 'Existing Student',
      email: 'existing.student@example.com',
      password: 'valid-pass-123',
    });
    mockGoogleProfile({
      sub: 'google-subject-existing',
      email: 'existing.student@example.com',
      email_verified: true,
      name: 'Google Profile Name',
    });
    const googleLogin = await finishGoogleLogin(accountApp);
    expect(googleLogin.headers.location).toBe('/chats');
    const profile = await currentUserFromGoogle(accountApp, cookieFrom(googleLogin));
    const passwordLogin = await request(accountApp).post('/api/auth/login').send({
      email: 'existing.student@example.com',
      password: 'valid-pass-123',
    });

    expect(profile.body.data.user.id).toBe(registration.body.data.user.id);
    expect(profile.body.data.user.name).toBe('Existing Student');
    expect(passwordLogin.status).toBe(200);
    expect(passwordLogin.body.data.user.id).toBe(registration.body.data.user.id);
  });

  it('does not link a matching email already attached to another Google account', async () => {
    const googleApp = createApp();
    const { transport } = mockGoogleProfile({
      sub: 'google-subject-owner',
      email: 'linked@example.com',
      email_verified: true,
      name: 'Linked User',
    });
    expect((await finishGoogleLogin(googleApp)).headers.location).toBe('/chats');
    transport.mockRestore();
    mockGoogleProfile({
      sub: 'google-subject-other',
      email: 'linked@example.com',
      email_verified: true,
      name: 'Other User',
    });
    const conflict = await finishGoogleLogin(googleApp);
    expect(conflict.headers.location).toBe('/login?google=conflict');
    expect(await UserModel.countDocuments({ email: 'linked@example.com' })).toBe(1);
  });

  it('does not create a session or account for an unverified Google email', async () => {
    const googleApp = createApp();
    mockGoogleProfile({
      sub: 'unverified-subject',
      email: 'unverified@example.com',
      email_verified: false,
      name: 'Unverified User',
    });
    const response = await finishGoogleLogin(googleApp);
    expect(response.headers.location).toBe('/login?google=failed');
    expect(response.headers['set-cookie']).toHaveLength(1);
    expect(await UserModel.countDocuments({ email: 'unverified@example.com' })).toBe(0);
  });

  it('authenticates /me, rotates refresh tokens, and rejects reuse', async () => {
    const registration = await request(app).post('/api/auth/register').send({
      name: 'Student',
      email: 'rotate@example.com',
      password: 'valid-pass-123',
    });
    const oldCookie = cookieFrom(registration);
    const me = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${registration.body.data.accessToken}`);
    const missingToken = await request(app).get('/api/auth/me');
    const rotated = await request(app).post('/api/auth/refresh').set('Cookie', oldCookie);
    const reused = await request(app).post('/api/auth/refresh').set('Cookie', oldCookie);

    expect(me.status).toBe(200);
    expect(missingToken.status).toBe(401);
    expect(rotated.status).toBe(200);
    expect(cookieFrom(rotated)).not.toBe(oldCookie);
    expect(reused.status).toBe(401);
    expect(reused.body.error.code).toBe('INVALID_TOKEN');
  });

  it('clears refresh credentials on logout and limits the eleventh auth request', async () => {
    const registered = await request(app).post('/api/auth/register').send({
      name: 'Student',
      email: 'logout@example.com',
      password: 'valid-pass-123',
    });
    const cookie = cookieFrom(registered);
    const logout = await request(app).post('/api/auth/logout').set('Cookie', cookie);
    const afterLogout = await request(app).post('/api/auth/refresh').set('Cookie', cookie);
    const limiterApp = createApp();
    const attempts = [];
    for (let attempt = 0; attempt < 11; attempt += 1) {
      attempts.push(
        await request(limiterApp)
          .post('/api/auth/login')
          .send({ email: 'no@example.com', password: 'wrong-password' }),
      );
    }

    expect(logout.status).toBe(200);
    expect(afterLogout.status).toBe(401);
    expect(attempts.slice(0, 10).every((response) => response.status === 401)).toBe(true);
    expect(attempts.at(10)?.status).toBe(429);
  });

  it('updates only the name of the authenticated user', async () => {
    const profileApp = createApp();
    const registration = await request(profileApp).post('/api/auth/register').send({
      name: 'Student',
      email: 'rename@example.com',
      password: 'valid-pass-123',
    });
    const auth = `Bearer ${registration.body.data.accessToken}`;

    const updated = await request(profileApp)
      .patch('/api/auth/me')
      .set('Authorization', auth)
      .send({ name: '  New Name  ', email: 'changed@example.com' });
    const invalid = await request(profileApp)
      .patch('/api/auth/me')
      .set('Authorization', auth)
      .send({ name: '   ' });
    const tooLong = await request(profileApp)
      .patch('/api/auth/me')
      .set('Authorization', auth)
      .send({ name: 'a'.repeat(61) });
    const anonymous = await request(profileApp).patch('/api/auth/me').send({ name: 'Nope' });

    expect(updated.status).toBe(200);
    expect(updated.body.data.user).toEqual({
      id: registration.body.data.user.id,
      name: 'New Name',
      email: 'rename@example.com',
    });
    expect(invalid.status).toBe(400);
    expect(tooLong.status).toBe(400);
    expect(anonymous.status).toBe(401);
    expect((await UserModel.findOne({ email: 'rename@example.com' }))?.name).toBe('New Name');
  });

  it('changes the password and ends the refresh session', async () => {
    const passwordApp = createApp();
    const credentials = { email: 'change@example.com', password: 'valid-pass-123' };
    const registration = await request(passwordApp)
      .post('/api/auth/register')
      .send({ name: 'Student', ...credentials });
    const oldCookie = cookieFrom(registration);
    const auth = `Bearer ${registration.body.data.accessToken}`;
    const change = (body: object) =>
      request(passwordApp).post('/api/auth/change-password').set('Authorization', auth).send(body);

    const wrong = await change({ currentPassword: 'wrong-pass-123', newPassword: 'new-pass-456' });
    const short = await change({ currentPassword: credentials.password, newPassword: 'short' });
    const changed = await change({ currentPassword: credentials.password, newPassword: 'new-pass-456' });
    const refresh = await request(passwordApp).post('/api/auth/refresh').set('Cookie', oldCookie);
    const oldLogin = await request(passwordApp).post('/api/auth/login').send(credentials);
    const newLogin = await request(passwordApp)
      .post('/api/auth/login')
      .send({ ...credentials, password: 'new-pass-456' });

    expect(wrong.status).toBe(400);
    expect(wrong.body.error.code).toBe('INVALID_CURRENT_PASSWORD');
    expect(short.status).toBe(400);
    expect(changed.status).toBe(200);
    expect(cookieFrom(changed)).toBe('refresh_token=');
    expect(refresh.status).toBe(401);
    expect(oldLogin.status).toBe(401);
    expect(newLogin.status).toBe(200);
  });

  it('rejects password changes for Google-only and anonymous users', async () => {
    const passwordApp = createApp();
    const user = await UserModel.create({
      name: 'Google Student',
      email: 'google.only@example.com',
      googleId: 'google-only-subject',
    });
    const auth = `Bearer ${createAccessToken(user._id.toString())}`;
    const body = { currentPassword: 'anything-123', newPassword: 'new-pass-456' };

    const google = await request(passwordApp)
      .post('/api/auth/change-password')
      .set('Authorization', auth)
      .send(body);
    const anonymous = await request(passwordApp).post('/api/auth/change-password').send(body);
    const profile = await request(passwordApp).get('/api/auth/me').set('Authorization', auth);

    expect(google.status).toBe(400);
    expect(google.body.error.code).toBe('NO_PASSWORD');
    expect(anonymous.status).toBe(401);
    expect(profile.body.data.hasPassword).toBe(false);
    expect(profile.body.data.user).not.toHaveProperty('passwordHash');
  });

  it('limits the eleventh password-change attempt', async () => {
    const passwordApp = createApp();
    const registration = await request(passwordApp).post('/api/auth/register').send({
      name: 'Student',
      email: 'limit@example.com',
      password: 'valid-pass-123',
    });
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 11; attempt += 1) {
      const response = await request(passwordApp)
        .post('/api/auth/change-password')
        .set('Authorization', `Bearer ${registration.body.data.accessToken}`)
        .send({ currentPassword: 'wrong-pass-123', newPassword: 'new-pass-456' });
      statuses.push(response.status);
    }

    expect(statuses.slice(0, 10).every((status) => status === 400)).toBe(true);
    expect(statuses[10]).toBe(429);
  });
});
