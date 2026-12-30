import cookieParser from 'cookie-parser';
import express from 'express';
import type { RequestHandler } from 'express';
import { matchedData } from 'express-validator';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthController } from './controller/auth.controller.js';
import type { ChatController } from './controller/chat.controller.js';
import { errorMiddleware } from './middleware/error.middleware.js';
import { createAuthRouter } from './routes/auth.routes.js';
import { createChatRouter } from './routes/chat.routes.js';
import { createAccessToken } from './utils/tokens.js';

const OBJECT_ID = '64b7f0c2a1b2c3d4e5f60718';
const bearer = `Bearer ${createAccessToken(OBJECT_ID)}`;

/** A handler that records the validated values it receives and answers 200. */
function spyHandler(): RequestHandler & { received: unknown[] } {
  const received: unknown[] = [];
  const handler: RequestHandler = (req, res) => {
    received.push(matchedData(req));
    res.status(200).json({ ok: true });
  };
  return Object.assign(handler, { received });
}

function authApp() {
  const controller = {
    register: spyHandler(),
    login: spyHandler(),
    googleLogin: spyHandler(),
    refresh: spyHandler(),
    logout: spyHandler(),
    me: spyHandler(),
    updateMe: spyHandler(),
    changePassword: spyHandler(),
  };
  const app = express();
  app.use(express.json());
  app.use('/api/auth', createAuthRouter(controller as unknown as AuthController));
  app.use(errorMiddleware);
  return { app, controller };
}

function chatApp() {
  const controller = {
    branchMessage: spyHandler(),
    sendMessage: spyHandler(),
    regenerate: spyHandler(),
    list: spyHandler(),
    rename: spyHandler(),
    pin: spyHandler(),
    updateTools: spyHandler(),
    updateStyle: spyHandler(),
    listMessages: spyHandler(),
    get: spyHandler(),
    search: spyHandler(),
  };
  const app = express();
  app.use(express.json());
  app.use('/api/conversation', createChatRouter(controller as unknown as ChatController));
  app.use(errorMiddleware);
  return { app, controller };
}

// Expected errors are logged as JSON; keep the test output quiet.
beforeEach(() => void vi.spyOn(console, 'error').mockImplementation(() => undefined));
afterEach(() => void vi.restoreAllMocks());

const validRegister = { name: 'Student', email: 'student@example.com', password: 'valid-pass-123' };

describe('auth route validation', () => {
  it.each([
    ['name is an array', { ...validRegister, name: ['Student'] }, 'name'],
    ['name is an object', { ...validRegister, name: { first: 'Student' } }, 'name'],
    ['name is empty', { ...validRegister, name: '   ' }, 'name'],
    ['name is too long', { ...validRegister, name: 'a'.repeat(61) }, 'name'],
    ['email is an array', { ...validRegister, email: ['student@example.com'] }, 'email'],
    ['email is invalid', { ...validRegister, email: 'not-an-email' }, 'email'],
    ['password is an array', { ...validRegister, password: ['valid-pass-123'] }, 'password'],
    ['password is too short', { ...validRegister, password: 'short' }, 'password'],
    ['password is too long', { ...validRegister, password: 'a'.repeat(73) }, 'password'],
  ])('register rejects when %s before the controller runs', async (_label, body, field) => {
    const { app, controller } = authApp();

    const response = await request(app).post('/api/auth/register').send(body);

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(response.body.error.details.map((detail: { field: string }) => detail.field)).toContain(field);
    expect(controller.register.received).toHaveLength(0);
  });

  it.each([
    ['email is an array', { email: ['student@example.com'], password: 'valid-pass-123' }],
    ['email is invalid', { email: 'nope', password: 'valid-pass-123' }],
    ['password is an array', { email: 'student@example.com', password: ['valid-pass-123'] }],
    ['password is missing', { email: 'student@example.com' }],
  ])('login rejects when %s before the controller runs', async (_label, body) => {
    const { app, controller } = authApp();

    const response = await request(app).post('/api/auth/login').send(body);

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(controller.login.received).toHaveLength(0);
  });

  it('register passes only trimmed, normalized, known fields to the controller', async () => {
    const { app, controller } = authApp();

    await request(app)
      .post('/api/auth/register')
      .send({
        name: '  Student  ',
        email: ' Student@Example.com ',
        password: 'valid-pass-123',
        role: 'admin',
      })
      .expect(200);

    expect(controller.register.received).toEqual([
      { name: 'Student', email: 'student@example.com', password: 'valid-pass-123' },
    ]);
  });
});

describe('chat route validation', () => {
  const invalidIds = ['not-an-id', '123', `${OBJECT_ID}0`];

  it.each([
    ['content is an array', { content: ['hello'] }],
    ['content is an object', { content: { text: 'hello' } }],
    ['content is empty', { content: '   ' }],
    ['content is too long', { content: 'a'.repeat(4001) }],
    ['conversationId is invalid', { content: 'hello', conversationId: 'not-an-id' }],
    ['conversationId is an array', { content: 'hello', conversationId: [OBJECT_ID] }],
    ['conversationId is null', { content: 'hello', conversationId: null }],
  ])('sending a message rejects when %s before the controller runs', async (_label, body) => {
    const { app, controller } = chatApp();

    const response = await request(app).post('/api/conversation').set('Authorization', bearer).send(body);

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(controller.sendMessage.received).toHaveLength(0);
  });

  it.each([
    ['title is an array', { title: ['New name'] }],
    ['title is an object', { title: { name: 'New name' } }],
    ['title is empty', { title: '  ' }],
    ['title is too long', { title: 'a'.repeat(81) }],
  ])('renaming rejects when %s before the controller runs', async (_label, body) => {
    const { app, controller } = chatApp();

    const response = await request(app)
      .patch(`/api/conversation/${OBJECT_ID}`)
      .set('Authorization', bearer)
      .send(body);

    expect(response.status).toBe(400);
    expect(controller.rename.received).toHaveLength(0);
  });

  it.each([
    ['style is missing', {}],
    ['style is unknown', { style: 'pirate' }],
    ['style is empty', { style: '' }],
    ['style has the wrong case', { style: 'Concise' }],
    ['style is null', { style: null }],
    ['style is an array', { style: ['concise'] }],
    ['style is an object', { style: { name: 'concise' } }],
    ['style is an object property name', { style: 'toString' }],
  ])('changing the style rejects when %s before the controller runs', async (_label, body) => {
    const { app, controller } = chatApp();

    const response = await request(app)
      .patch(`/api/conversation/${OBJECT_ID}/style`)
      .set('Authorization', bearer)
      .send(body);

    expect(response.status).toBe(400);
    expect(response.body.error.details[0].field).toBe('style');
    expect(controller.updateStyle.received).toHaveLength(0);
  });

  it.each(invalidIds)(
    'conversation routes reject the invalid id %s before the controller runs',
    async (id) => {
      const { app, controller } = chatApp();

      const rename = await request(app)
        .patch(`/api/conversation/${id}`)
        .set('Authorization', bearer)
        .send({ title: 'Name' });
      const style = await request(app)
        .patch(`/api/conversation/${id}/style`)
        .set('Authorization', bearer)
        .send({ style: 'concise' });
      const get = await request(app).get(`/api/conversation/${id}`).set('Authorization', bearer);
      const messages = await request(app)
        .get(`/api/conversation/${id}/messages`)
        .set('Authorization', bearer);

      for (const response of [rename, style, get, messages]) {
        expect(response.status).toBe(400);
        expect(response.body.error.details[0].field).toBe('conversationId');
      }
      expect(
        [controller.rename, controller.updateStyle, controller.get, controller.listMessages].flatMap(
          (handler) => handler.received,
        ),
      ).toHaveLength(0);
    },
  );

  it.each([
    ['pinned is a string', { pinned: 'true' }],
    ['pinned is missing', {}],
    ['pinned is an object', { pinned: { value: true } }],
  ])('pin rejects when %s before the controller runs', async (_label, body) => {
    const { app, controller } = chatApp();

    const response = await request(app)
      .patch(`/api/conversation/${OBJECT_ID}/pin`)
      .set('Authorization', bearer)
      .send(body);

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(controller.pin.received).toHaveLength(0);
  });

  it.each(invalidIds)('pin rejects the invalid conversation id %s before the controller runs', async (id) => {
    const { app, controller } = chatApp();

    const response = await request(app)
      .patch(`/api/conversation/${id}/pin`)
      .set('Authorization', bearer)
      .send({ pinned: true });

    expect(response.status).toBe(400);
    expect(response.body.error.details[0].field).toBe('conversationId');
    expect(controller.pin.received).toHaveLength(0);
  });

  it('passes only validated fields to the controller, never a client-supplied owner', async () => {
    const { app, controller } = chatApp();

    await request(app)
      .patch(`/api/conversation/${OBJECT_ID}`)
      .set('Authorization', bearer)
      .send({ title: '  New name  ', userId: 'someone-else', extra: true })
      .expect(200);
    await request(app)
      .post('/api/conversation')
      .set('Authorization', bearer)
      .send({ content: '  hello  ', userId: 'someone-else' })
      .expect(200);

    expect(controller.rename.received).toEqual([{ conversationId: OBJECT_ID, title: 'New name' }]);
    expect(controller.sendMessage.received).toEqual([{ content: 'hello' }]);
  });

  it('requires authentication before any validation or controller work', async () => {
    const { app, controller } = chatApp();

    const response = await request(app)
      .post('/api/conversation')
      .send({ content: ['x'] });

    expect(response.status).toBe(401);
    expect(controller.sendMessage.received).toHaveLength(0);
  });

  it('ignores query values on list and does not need any input', async () => {
    const { app, controller } = chatApp();

    await request(app)
      .get('/api/conversation?userId=someone-else&limit=abc')
      .set('Authorization', bearer)
      .expect(200);

    expect(controller.list.received).toEqual([{}]);
  });
});

describe('refresh cookie handling', () => {
  function cookieApp() {
    const users = { clearRefreshToken: vi.fn(), findById: vi.fn(), updateRefreshToken: vi.fn() };
    const app = express();
    app.use(express.json());
    app.use(cookieParser());
    app.use('/api/auth', createAuthRouter(new AuthController(users as never)));
    app.use(errorMiddleware);
    return { app, users };
  }

  it.each(['refresh_token=j:{"a":1}', 'refresh_token=j:["x"]', 'refresh_token=not-a-jwt'])(
    'refresh answers 401 for the bad cookie %s without touching the database',
    async (cookie) => {
      const { app, users } = cookieApp();

      const response = await request(app).post('/api/auth/refresh').set('Cookie', cookie);

      expect(response.status).toBe(401);
      expect(response.body.error.code).toBe('INVALID_TOKEN');
      expect(users.findById).not.toHaveBeenCalled();
      expect(users.updateRefreshToken).not.toHaveBeenCalled();
    },
  );

  it('refresh and logout still work without any cookie', async () => {
    const { app } = cookieApp();

    await request(app).post('/api/auth/refresh').expect(401);
    await request(app).post('/api/auth/logout').expect(200);
  });
});
