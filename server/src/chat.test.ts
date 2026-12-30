import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { AIMessage } from '@langchain/core/messages';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';
import { buildAgent } from './agent/agent.js';
import { RESPONSE_STYLES } from './agent/responseStyles.js';
import { buildTitleAgent } from './agent/titleAgent.js';
import { createApp } from './app.js';
import { ChatModel } from './models/chat.model.js';
import { MessageModel } from './models/message.model.js';
import { UserModel } from './models/user.model.js';
import { ScriptedModel } from './test/scriptedModel.js';

let mongo: MongoMemoryServer;

/** Creates an app whose reply and title agents return scripted messages. */
function scriptedApp(
  replies: AIMessage[],
  titles: AIMessage[] = [],
  beforeGenerate?: (responseIndex: number) => Promise<void>,
) {
  return createApp({
    buildAgent: (_model, disabledTools) =>
      buildAgent(new ScriptedModel(replies, beforeGenerate), disabledTools),
    buildTitleAgent: () => buildTitleAgent(new ScriptedModel(titles)),
  });
}

/** Creates an app that records the system prompt and disabled tools used for every reply. */
function promptRecordingApp() {
  const prompts: string[] = [];
  const disabledTools: string[][] = [];
  const app = createApp({
    buildAgent: (_model, disabled = [], style) => {
      const model = new ScriptedModel(Array.from({ length: 5 }, () => new AIMessage('Hello')));
      const generate = model._generate.bind(model);
      vi.spyOn(model, '_generate').mockImplementation((messages, ...rest) => {
        prompts.push(messages[0]!.text);
        disabledTools.push([...disabled]);
        return generate(messages, ...rest);
      });
      return buildAgent(model, disabled, style);
    },
    buildTitleAgent: () => buildTitleAgent(new ScriptedModel(Array.from({ length: 5 }, () => new AIMessage('Title')))),
  });
  return { app, prompts, disabledTools };
}

async function register(app: ReturnType<typeof createApp>, email: string) {
  const response = await request(app).post('/api/auth/register').send({
    name: 'Student',
    email,
    password: 'valid-pass-123',
  });
  return response.body.data.accessToken as string;
}

function conversationIdFrom(stream: string) {
  return /event: conversation\ndata: \{"conversationId":"([a-f0-9]{24})"/.exec(stream)?.[1] ?? '';
}

describe('conversation API', () => {
  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await Promise.all([
      ChatModel.deleteMany({}),
      MessageModel.deleteMany({}),
      UserModel.deleteMany({}),
    ]);
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongo?.stop();
  });

  it('saves initial tool settings and uses the saved settings on later replies', async () => {
    const settings: string[][] = [];
    const app = createApp({
      buildAgent: (_model, disabledTools = []) => {
        settings.push([...disabledTools]);
        return buildAgent(
          new ScriptedModel(Array.from({ length: 4 }, () => new AIMessage('Hello'))),
          disabledTools,
        );
      },
      buildTitleAgent: () =>
        buildTitleAgent(new ScriptedModel([new AIMessage('Greeting'), new AIMessage('Another')])),
    });
    const token = await register(app, 'tool-settings@example.com');
    const first = await request(app)
      .post('/api/conversation')
      .set('Authorization', `Bearer ${token}`)
      .send({ content: 'Hi', disabledTools: ['calculator'] });
    const chatId = conversationIdFrom(first.text);
    expect(first.status).toBe(200);
    expect((await ChatModel.findById(chatId))?.disabledTools).toEqual(['calculator']);
    const other = await request(app)
      .post('/api/conversation')
      .set('Authorization', `Bearer ${token}`)
      .send({ content: 'Another chat' });
    const otherChatId = conversationIdFrom(other.text);
    expect((await ChatModel.findById(otherChatId))?.disabledTools).toEqual([]);

    const updated = await request(app)
      .patch(`/api/conversation/${chatId}/tools`)
      .set('Authorization', `Bearer ${token}`)
      .send({ disabledTools: ['current_time'] });
    expect(updated.status).toBe(200);
    expect(updated.body.data.conversation.disabledTools).toEqual(['current_time']);
    const second = await request(app)
      .post('/api/conversation')
      .set('Authorization', `Bearer ${token}`)
      .send({ content: 'Again', conversationId: chatId });
    const continuedOther = await request(app)
      .post('/api/conversation')
      .set('Authorization', `Bearer ${token}`)
      .send({ content: 'Continue', conversationId: otherChatId });
    expect(second.text).toContain('event: done');
    expect(continuedOther.text).toContain('event: done');
    // The all-enabled agent is cached and reused for the second chat.
    expect(settings).toEqual([['calculator'], [], ['current_time']]);
  });

  it('rejects unknown tool names and prevents changes to another user’s chat', async () => {
    const app = scriptedApp([]);
    await register(app, 'tools-owner@example.com');
    const otherToken = await register(app, 'tools-other@example.com');
    const owner = await UserModel.findOne({ email: 'tools-owner@example.com' });
    const chat = await ChatModel.create({ userId: owner?._id });
    const invalid = await request(app)
      .patch(`/api/conversation/${chat._id}/tools`)
      .set('Authorization', `Bearer ${otherToken}`)
      .send({ disabledTools: ['unknown_tool'] });
    const forbidden = await request(app)
      .patch(`/api/conversation/${chat._id}/tools`)
      .set('Authorization', `Bearer ${otherToken}`)
      .send({ disabledTools: ['calculator'] });
    const invalidStart = await request(app)
      .post('/api/conversation')
      .set('Authorization', `Bearer ${otherToken}`)
      .send({ content: 'Hi', disabledTools: ['unknown_tool'] });
    expect(invalid.status).toBe(400);
    expect(invalidStart.status).toBe(400);
    expect(forbidden.status).toBe(404);
    expect((await ChatModel.findById(chat._id))?.disabledTools).toEqual([]);
  });

  it('starts a chat with the chosen style and keeps using it for later replies', async () => {
    const { app, prompts } = promptRecordingApp();
    const token = await register(app, 'style@example.com');
    const send = (body: object) =>
      request(app).post('/api/conversation').set('Authorization', `Bearer ${token}`).send(body);

    const concise = await send({ content: 'Hi', style: 'concise' });
    const conciseId = conversationIdFrom(concise.text);
    const plain = await send({ content: 'Hi' });
    const plainId = conversationIdFrom(plain.text);
    await send({ content: 'Again', conversationId: conciseId });
    await send({ content: 'Again', conversationId: plainId });

    expect((await ChatModel.findById(conciseId))?.style).toBe('concise');
    expect((await ChatModel.findById(plainId))?.style).toBe('default');
    expect(prompts).toHaveLength(4);
    expect(prompts[0]).toContain(RESPONSE_STYLES.concise);
    expect(prompts[1]).not.toContain(RESPONSE_STYLES.concise);
    expect(prompts[2]).toBe(prompts[0]);
    expect(prompts[3]).toBe(prompts[1]);
  });

  it('regenerates an answer in the current style of the chat', async () => {
    const { app, prompts } = promptRecordingApp();
    const token = await register(app, 'style-regenerate@example.com');
    const authorization = { Authorization: `Bearer ${token}` };

    const first = await request(app).post('/api/conversation').set(authorization).send({ content: 'Hi', style: 'concise' });
    const url = `/api/conversation/${conversationIdFrom(first.text)}`;
    const sameStyle = await request(app).post(`${url}/regenerate`).set(authorization);
    await request(app).patch(`${url}/style`).set(authorization).send({ style: 'detailed' });
    const newStyle = await request(app).post(`${url}/regenerate`).set(authorization);

    expect(sameStyle.text).toContain('event: done');
    expect(newStyle.text).toContain('event: done');
    expect(prompts).toHaveLength(3);
    expect(prompts[0]).toContain(RESPONSE_STYLES.concise);
    expect(prompts[1]).toBe(prompts[0]);
    expect(prompts[2]).toContain(RESPONSE_STYLES.detailed);
  });

  it('changes the style of an owned chat and uses it for the next reply', async () => {
    const { app, prompts } = promptRecordingApp();
    const token = await register(app, 'style-change@example.com');
    const send = (body: object) =>
      request(app).post('/api/conversation').set('Authorization', `Bearer ${token}`).send(body);
    const chatId = conversationIdFrom((await send({ content: 'Hi' })).text);

    for (const style of ['detailed', 'friendly', 'default'] as const) {
      const before = await ChatModel.findById(chatId);
      const updated = await request(app).patch(`/api/conversation/${chatId}/style`)
        .set('Authorization', `Bearer ${token}`).send({ style });
      expect(updated.status).toBe(200);
      expect(updated.body).toMatchObject({ success: true, data: { conversation: { id: chatId, style } } });
      // Picking a style is not chat activity, so it must not reorder the sidebar.
      expect(updated.body.data.conversation.updatedAt).toBe(before!.updatedAt.toISOString());
      await send({ content: 'Again', conversationId: chatId });
    }

    expect(prompts[1]).toBe(`${prompts[0]}\n${RESPONSE_STYLES.detailed}`);
    expect(prompts[2]).toBe(`${prompts[0]}\n${RESPONSE_STYLES.friendly}`);
    expect(prompts[3]).toBe(prompts[0]);
  });

  it('does not allow another user, or a signed-out user, to change a chat style', async () => {
    const { app } = promptRecordingApp();
    await register(app, 'style-owner@example.com');
    const otherToken = await register(app, 'style-other@example.com');
    const owner = await UserModel.findOne({ email: 'style-owner@example.com' });
    const chat = await ChatModel.create({ userId: owner!._id });
    const url = `/api/conversation/${chat._id}/style`;

    const other = await request(app).patch(url).set('Authorization', `Bearer ${otherToken}`).send({ style: 'concise' });
    const signedOut = await request(app).patch(url).send({ style: 'concise' });

    expect(other.status).toBe(404);
    expect(other.body.error.code).toBe('CONVERSATION_NOT_FOUND');
    expect(signedOut.status).toBe(401);
    expect((await ChatModel.findById(chat._id))?.style).toBe('default');
  });

  it('applies the style together with disabled tools', async () => {
    const { app, prompts, disabledTools } = promptRecordingApp();
    const token = await register(app, 'style-tools@example.com');

    const response = await request(app).post('/api/conversation').set('Authorization', `Bearer ${token}`)
      .send({ content: 'Hi', style: 'friendly', disabledTools: ['calculator'] });

    expect(response.text).toContain('event: done');
    expect(prompts[0]).toContain(RESPONSE_STYLES.friendly);
    expect(disabledTools[0]).toEqual(['calculator']);
  });

  it('treats chats saved before styles existed as default', async () => {
    const { app, prompts } = promptRecordingApp();
    const token = await register(app, 'old-chat@example.com');
    const user = await UserModel.findOne({ email: 'old-chat@example.com' });
    const { insertedId } = await ChatModel.collection.insertOne({
      userId: user!._id, title: 'Old chat', createdAt: new Date(), updatedAt: new Date(),
    } as never);

    const list = await request(app).get('/api/conversation').set('Authorization', `Bearer ${token}`);
    const reply = await request(app).post('/api/conversation').set('Authorization', `Bearer ${token}`)
      .send({ content: 'Hi', conversationId: insertedId.toString() });

    expect(list.body.data.conversations[0].style).toBe('default');
    expect(reply.text).toContain('event: done');
    expect(prompts[0]).not.toContain('\n');
  });

  it('rejects an invalid first style, or a style sent for an existing chat, without saving anything', async () => {
    const { app, prompts } = promptRecordingApp();
    const token = await register(app, 'style-invalid@example.com');
    const user = await UserModel.findOne({ email: 'style-invalid@example.com' });
    const chat = await ChatModel.create({ userId: user!._id });
    const send = (body: object) =>
      request(app).post('/api/conversation').set('Authorization', `Bearer ${token}`).send(body);

    const invalid = await send({ content: 'Hi', style: 'pirate' });
    const existing = await send({ content: 'Hi', style: 'concise', conversationId: chat._id.toString() });

    expect(invalid.status).toBe(400);
    expect(existing.status).toBe(400);
    expect(await ChatModel.countDocuments()).toBe(1);
    expect(await MessageModel.countDocuments()).toBe(0);
    expect((await ChatModel.findById(chat._id))?.style).toBe('default');
    expect(prompts).toHaveLength(0);
  });

  it('starts a conversation, streams the reply, saves both messages, and saves the AI title', async () => {
    const titleModel = new ScriptedModel([new AIMessage('"Title: The Ultimate Answer."')]);
    const titleSpy = vi.spyOn(titleModel, '_generate');

    const app = createApp({
      buildAgent: () => buildAgent(new ScriptedModel([new AIMessage('The answer is 42.')])),
      buildTitleAgent: () => buildTitleAgent(titleModel),
    });
    const token = await register(app, 'stream@example.com');
    const response = await request(app)
      .post('/api/conversation')
      .set('Authorization', `Bearer ${token}`)
      .send({ content: 'What is the answer?' });
    const chatId = conversationIdFrom(response.text);
    const messages = await MessageModel.find({ chatId }).sort({ createdAt: 1 });
    const savedChat = await ChatModel.findById(chatId);

    expect(response.status).toBe(200);
    expect(response.text).toMatch(
      /^event: conversation\ndata: \{"conversationId":"[a-f0-9]{24}","title":"New chat"\}/,
    );
    expect(response.text).toContain('event: token');
    expect(response.text).toContain('event: done');
    expect(response.text).toContain(
      `event: title\ndata: {"conversationId":"${chatId}","title":"The Ultimate Answer"}`,
    );
    expect(messages.map((message) => message.role)).toEqual(['user', 'assistant']);
    expect(messages[1].content).toBe('The answer is 42.');
    expect(savedChat?.title).toBe('The Ultimate Answer');
    expect(titleSpy).toHaveBeenCalledTimes(1);

    const titleMessages = titleSpy.mock.calls[0][0];

    expect(titleMessages).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          content: 'User: What is the answer?\nAssistant: The answer is 42.',
        }),
      ]),
    );
  });

  it('generates a title from the first user message after a successful retry', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const titleModel = new ScriptedModel([new AIMessage('Docker Networking')]);
    const titleSpy = vi.spyOn(titleModel, '_generate');
    const replyModel = new ScriptedModel([new AIMessage('Docker containers communicate through networks.')]);

    vi.spyOn(replyModel, '_generate').mockRejectedValueOnce(new Error('Simulated assistant failure'));

    const app = createApp({
      buildAgent: () => buildAgent(replyModel),
      buildTitleAgent: () => buildTitleAgent(titleModel),
    });

    const token = await register(app, 'retry-title@example.com');
    const first = await request(app)
      .post('/api/conversation')
      .set('Authorization', `Bearer ${token}`)
      .send({ content: 'Explain Docker networking.' });

    const chatId = conversationIdFrom(first.text);
    expect(first.text).toContain('event: error');
    expect(first.text).not.toContain('event: done');
    expect(first.text).not.toContain('event: title');
    expect(titleSpy).not.toHaveBeenCalled();

    expect((await ChatModel.findById(chatId))?.title).toBe('New chat');

    const second = await request(app).post('/api/conversation').set('Authorization', `Bearer ${token}`).send({
      content: 'Please try again.',
      conversationId: chatId,
    });

    expect(second.text).toContain('event: done');
    expect(second.text).toContain('event: title');
    expect(titleSpy).toHaveBeenCalledTimes(1);
    expect((await ChatModel.findById(chatId))?.title).toBe('Docker Networking');

    const titleMessages = titleSpy.mock.calls[0][0];

    expect(titleMessages).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          content:
            'User: Explain Docker networking.\nAssistant: Docker containers communicate through networks.',
        }),
      ]),
    );
  });

  it('continues an existing conversation without creating or renaming one', async () => {
    const app = scriptedApp(
      [new AIMessage('Hi!'), new AIMessage('Still here.')],
      [new AIMessage('Friendly Greeting')],
    );
    const token = await register(app, 'continue@example.com');
    const first = await request(app).post('/api/conversation').set('Authorization', `Bearer ${token}`)
      .send({ content: 'Hello' });

    const chatId = conversationIdFrom(first.text);
    const second = await request(app).post('/api/conversation').set('Authorization', `Bearer ${token}`)
      .send({ content: 'Are you there?', conversationId: chatId });
    const messages = await MessageModel.find({ chatId }).sort({ createdAt: 1 });

    expect(second.status).toBe(200);
    expect(second.text).toContain(
      `event: conversation\ndata: {"conversationId":"${chatId}","title":"Friendly Greeting"}`,
    );
    expect(second.text).not.toContain('event: title');
    expect(messages.map((message) => message.content)).toEqual([
      'Hello',
      'Hi!',
      'Are you there?',
      'Still here.',
    ]);
    expect(await ChatModel.countDocuments()).toBe(1);
  });

  it('falls back to the first message when the title agent fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const app = scriptedApp([new AIMessage('Sure.')]);
    const token = await register(app, 'fallback@example.com');
    const content = 'Plan a relaxed three-day weekend itinerary for Kyoto in spring';
    const response = await request(app).post('/api/conversation').set('Authorization', `Bearer ${token}`)
      .send({ content });

    const savedChat = await ChatModel.findById(conversationIdFrom(response.text));

    expect(response.text).toContain('event: done');
    expect(savedChat?.title).toBe(content.slice(0, 40).trim());
    expect(response.text).toContain(`"title":"${content.slice(0, 40).trim()}"`);
  });

  it('lists and gets conversations, and hides conversations owned by another user', async () => {
    const app = scriptedApp([new AIMessage('Hello.')], [new AIMessage('Greeting')]);
    const firstToken = await register(app, 'first@example.com');
    const secondToken = await register(app, 'second@example.com');
    const created = await request(app).post('/api/conversation').set('Authorization', `Bearer ${firstToken}`)
      .send({ content: 'Hi' });

    const chatId = conversationIdFrom(created.text);

    const list = await request(app).get('/api/conversation').set('Authorization', `Bearer ${firstToken}`);
    const get = await request(app).get(`/api/conversation/${chatId}`).set('Authorization', `Bearer ${firstToken}`);
    const messages = await request(app).get(`/api/conversation/${chatId}/messages`)
      .set('Authorization', `Bearer ${firstToken}`);
    const hidden = await request(app).get(`/api/conversation/${chatId}`).set('Authorization', `Bearer ${secondToken}`);
    const hijack = await request(app).post('/api/conversation').set('Authorization', `Bearer ${secondToken}`)
      .send({ content: 'Let me in', conversationId: chatId });

    expect(list.body.data.conversations).toHaveLength(1);
    expect(get.body.data.conversation).toMatchObject({
      id: chatId,
      title: 'Greeting',
    });
    expect(messages.body.data.messages).toHaveLength(2);
    expect(hidden.status).toBe(404);
    expect(hidden.body.error.code).toBe('CONVERSATION_NOT_FOUND');
    expect(hijack.status).toBe(404);
    expect(hijack.body.error.code).toBe('CONVERSATION_NOT_FOUND');
    expect(await MessageModel.countDocuments({ content: 'Let me in' })).toBe(0);
  });

  it('searches messages across conversations and isolates results by user', async () => {
    const app = scriptedApp([]);
    const ownerToken = await register(app, 'search-owner@example.com');
    await register(app, 'search-other@example.com');
    const owner = await UserModel.findOne({ email: 'search-owner@example.com' });
    const other = await UserModel.findOne({ email: 'search-other@example.com' });

    const ownerChat = await ChatModel.create({
      userId: owner!._id,
      title: 'Owner Project',
    });

    const otherChat = await ChatModel.create({
      userId: other!._id,
      title: 'Other Project',
    });

    await MessageModel.create({
      chatId: ownerChat._id,
      userId: owner!._id,
      role: 'user',
      content: 'OpenAI integration needs testing',
    });

    await MessageModel.create({
      chatId: otherChat._id,
      userId: other!._id,
      role: 'user',
      content: 'OpenAI integration needs testing',
    });

    await MessageModel.init();

    const response = await request(app)
      .get('/api/conversation/search')
      .query({ q: 'OpenAI (integration)!' })
      .set('Authorization', `Bearer ${ownerToken}`);

    expect(response.status).toBe(200);
    expect(response.body.data.results).toHaveLength(1);
    expect(response.body.data.results[0]).toMatchObject({
      chatId: ownerChat._id.toString(),
      chatTitle: 'Owner Project',
      messageId: expect.any(String),
      snippet: 'OpenAI integration needs testing',
    });
  });

  it('renames an owned conversation and returns the updated conversation', async () => {
    const app = scriptedApp([]);
    const token = await register(app, 'rename@example.com');
    const user = await UserModel.findOne({ email: 'rename@example.com' });
    const chat = await ChatModel.create({ userId: user?._id });

    const response = await request(app)
      .patch(`/api/conversation/${chat._id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ title: 'Weekend plans' });

    expect(response.status).toBe(200);
    expect(response.body.data.conversation).toMatchObject({
      id: chat._id.toString(),
      title: 'Weekend plans',
    });
    expect((await ChatModel.findById(chat._id))?.title).toBe('Weekend plans');
  });

  it('pins and unpins an owned conversation and lists pinned conversations first', async () => {
    const app = scriptedApp([]);
    const token = await register(app, 'pin@example.com');
    const user = await UserModel.findOne({ email: 'pin@example.com' });

    const olderChat = await ChatModel.create({
      userId: user!._id,
      title: 'Older chat',
    });

    const newerChat = await ChatModel.create({
      userId: user!._id,
      title: 'Newer chat',
    });

    const olderActivity = new Date('2026-01-01T00:00:00.000Z');
    const newerActivity = new Date('2026-01-02T00:00:00.000Z');

    await ChatModel.updateOne(
      { _id: olderChat._id },
      { $set: { updatedAt: olderActivity } },
      { timestamps: false },
    );

    await ChatModel.updateOne(
      { _id: newerChat._id },
      { $set: { updatedAt: newerActivity } },
      { timestamps: false },
    );

    const originalUpdatedAt = (await ChatModel.findById(olderChat._id))!.updatedAt;

    // Pin the newer-activity chat first.
    const pinNewerChat = await request(app)
      .patch(`/api/conversation/${newerChat._id}/pin`)
      .set('Authorization', `Bearer ${token}`)
      .send({ pinned: true });

    expect(pinNewerChat.status).toBe(200);

    // Ensure the second pin receives a later timestamp.
    await new Promise((resolve) => setTimeout(resolve, 10));

    // Pin the older-activity chat more recently.
    const pin = await request(app)
      .patch(`/api/conversation/${olderChat._id}/pin`)
      .set('Authorization', `Bearer ${token}`)
      .send({ pinned: true });

    expect(pin.status).toBe(200);
    expect(pin.body.data.conversation.pinnedAt).toBeTruthy();

    const pinnedChat = await ChatModel.findById(olderChat._id);

    expect(pinnedChat?.updatedAt.getTime()).toBe(originalUpdatedAt.getTime());

    const list = await request(app).get('/api/conversation').set('Authorization', `Bearer ${token}`);

    expect(list.body.data.conversations.map((chat: { id: string }) => chat.id)).toEqual([
      olderChat._id.toString(),
      newerChat._id.toString(),
    ]);

    const unpin = await request(app)
      .patch(`/api/conversation/${olderChat._id}/pin`)
      .set('Authorization', `Bearer ${token}`)
      .send({ pinned: false });

    expect(unpin.status).toBe(200);
    expect(unpin.body.data.conversation.pinnedAt).toBeNull();

    const updatedList = await request(app).get('/api/conversation').set('Authorization', `Bearer ${token}`);

    expect(updatedList.body.data.conversations.map((chat: { id: string }) => chat.id)).toEqual([
      newerChat._id.toString(),
      olderChat._id.toString(),
    ]);
  });

  it('does not allow another user to pin a conversation', async () => {
    const app = scriptedApp([]);
    const ownerToken = await register(app, 'pin-owner@example.com');
    const otherToken = await register(app, 'pin-other@example.com');

    const owner = await UserModel.findOne({ email: 'pin-owner@example.com' });
    const chat = await ChatModel.create({
      userId: owner!._id,
      title: 'Private conversation',
    });

    const response = await request(app)
      .patch(`/api/conversation/${chat._id}/pin`)
      .set('Authorization', `Bearer ${otherToken}`)
      .send({ pinned: true });

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('CONVERSATION_NOT_FOUND');
    expect((await ChatModel.findById(chat._id))?.pinnedAt).toBeNull();

    const ownerList = await request(app)
      .get('/api/conversation')
      .set('Authorization', `Bearer ${ownerToken}`);

    expect(ownerList.body.data.conversations).toHaveLength(1);
  });

  it('rejects invalid pin values', async () => {
    const app = scriptedApp([]);
    const token = await register(app, 'invalid-pin@example.com');
    const user = await UserModel.findOne({ email: 'invalid-pin@example.com' });
    const chat = await ChatModel.create({ userId: user!._id });

    const response = await request(app)
      .patch(`/api/conversation/${chat._id}/pin`)
      .set('Authorization', `Bearer ${token}`)
      .send({ pinned: 'invalid' });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect((await ChatModel.findById(chat._id))?.pinnedAt).toBeNull();
  });

  it('does not overwrite a manual rename while automatic title generation is pending', async () => {
    let markTitleStarted!: () => void;
    const titleStarted = new Promise<void>((resolve) => {
      markTitleStarted = resolve;
    });

    let releaseTitle!: () => void;
    const titleGate = new Promise<void>((resolve) => {
      releaseTitle = resolve;
    });

    const titleModel = new ScriptedModel([new AIMessage('Automatic Title')]);
    const originalGenerate = titleModel._generate.bind(titleModel);
    const titleSpy = vi
      .spyOn(titleModel, '_generate')
      .mockImplementation(async (messages, options, runManager) => {
        markTitleStarted();
        await titleGate;
        return originalGenerate(messages, options, runManager);
      });

    const app = createApp({
      buildAgent: () => buildAgent(new ScriptedModel([new AIMessage('Here is your answer.')])),
      buildTitleAgent: () => buildTitleAgent(titleModel),
    });

    const token = await register(app, 'delayed-title@example.com');

    const responsePromise = request(app)
      .post('/api/conversation')
      .set('Authorization', `Bearer ${token}`)
      .send({ content: 'Explain Docker.' })
      .then((response) => response);

    // Wait until automatic title generation has started.
    await titleStarted;

    const chatId = (await ChatModel.findOne({}))!._id.toString();

    const rename = await request(app)
      .patch(`/api/conversation/${chatId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ title: 'My Manual Title' });

    expect(rename.status).toBe(200);

    // Allow automatic title generation to finish.
    releaseTitle();

    const response = await responsePromise;
    const savedChat = await ChatModel.findById(chatId);

    expect(titleSpy).toHaveBeenCalledTimes(1);
    expect(response.text).toContain('event: done');
    expect(response.text).not.toContain('event: title');
    expect(savedChat?.title).toBe('My Manual Title');
  });

  it('rejects an empty or overlong conversation title', async () => {
    const app = scriptedApp([]);
    const token = await register(app, 'invalid-rename@example.com');
    const user = await UserModel.findOne({ email: 'invalid-rename@example.com' });
    const chat = await ChatModel.create({ userId: user?._id });

    const empty = await request(app)
      .patch(`/api/conversation/${chat._id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ title: '   ' });

    const tooLong = await request(app)
      .patch(`/api/conversation/${chat._id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ title: 'a'.repeat(81) });

    expect(empty.status).toBe(400);
    expect(empty.body.error.details).toContainEqual({
      field: 'title',
      message: 'Title must be 1–80 characters',
    });
    expect(tooLong.status).toBe(400);
    expect(tooLong.body.error.details).toContainEqual({
      field: 'title',
      message: 'Title must be 1–80 characters',
    });
    expect((await ChatModel.findById(chat._id))?.title).toBe('New chat');
  });

  it('does not allow another user to rename a conversation', async () => {
    const app = scriptedApp([]);
    await register(app, 'rename-owner@example.com');
    const otherToken = await register(app, 'rename-other@example.com');
    const user = await UserModel.findOne({ email: 'rename-owner@example.com' });
    const chat = await ChatModel.create({ userId: user?._id });

    const response = await request(app)
      .patch(`/api/conversation/${chat._id}`)
      .set('Authorization', `Bearer ${otherToken}`)
      .send({ title: 'Not yours' });

    expect(response.status).toBe(404);
    expect(response.body).toMatchObject({
      success: false,
      error: { code: 'CONVERSATION_NOT_FOUND' },
    });
    expect((await ChatModel.findById(chat._id))?.title).toBe('New chat');
  });

  it('regenerates the latest assistant answer and replaces its token usage without creating another message', async () => {
    const app = scriptedApp(
      [
        new AIMessage({
          content: 'Original answer.',
          usage_metadata: {
            input_tokens: 12,
            output_tokens: 5,
            total_tokens: 17,
          },
        }),
        new AIMessage({
          content: 'Regenerated answer.',
          usage_metadata: {
            input_tokens: 20,
            output_tokens: 8,
            total_tokens: 28,
          },
        }),
      ],
      [new AIMessage('"Microservices overview"')],
    );
    const token = await register(app, 'regenerate@example.com');

    const first = await request(app)
      .post('/api/conversation')
      .set('Authorization', `Bearer ${token}`)
      .send({ content: 'Explain microservices.' });

    const chatId = conversationIdFrom(first.text);
    const originalMessages = await MessageModel.find({ chatId }).sort({ createdAt: 1 });
    const originalAssistantId = originalMessages[1]._id.toString();

    expect(originalMessages[1].usage).toMatchObject({
      inputTokens: 12,
      outputTokens: 5,
    });

    const regenerated = await request(app)
      .post(`/api/conversation/${chatId}/regenerate`)
      .set('Authorization', `Bearer ${token}`);

    const messages = await MessageModel.find({ chatId }).sort({ createdAt: 1 });

    expect(regenerated.status).toBe(200);
    expect(regenerated.text).toContain('event: token');
    expect(regenerated.text).toContain('event: done');
    expect(regenerated.text).toContain('"usage":{"inputTokens":20,"outputTokens":8}');
    expect(messages).toHaveLength(2);
    expect(messages[0].content).toBe('Explain microservices.');
    expect(messages[1]._id.toString()).toBe(originalAssistantId);
    expect(messages[1].content).toBe('Regenerated answer.');
    expect(messages[1].usage).toMatchObject({
      inputTokens: 20,
      outputTokens: 8,
    });
  });

  it('rejects a new message while regeneration owns the generation guard', async () => {
    let markGenerationStarted!: () => void;
    let releaseGeneration!: () => void;

    const generationStarted = new Promise<void>((resolve) => {
      markGenerationStarted = resolve;
    });

    const generationGate = new Promise<void>((resolve) => {
      releaseGeneration = resolve;
    });

    const app = scriptedApp(
      [new AIMessage('Original answer.'), new AIMessage('Regenerated answer.')],
      [],
      async (responseIndex) => {
        if (responseIndex === 1) {
          markGenerationStarted();
          await generationGate;
        }
      },
    );

    const token = await register(app, 'concurrent-send@example.com');

    const first = await request(app)
      .post('/api/conversation')
      .set('Authorization', `Bearer ${token}`)
      .send({ content: 'Explain microservices.' });

    const chatId = conversationIdFrom(first.text);

    const regeneration = request(app)
      .post(`/api/conversation/${chatId}/regenerate`)
      .set('Authorization', `Bearer ${token}`)
      .then((response) => response);

    await generationStarted;

    try {
      const concurrentMessage = await request(app)
        .post('/api/conversation')
        .set('Authorization', `Bearer ${token}`)
        .send({
          conversationId: chatId,
          content: 'Explain containers too.',
        });

      expect(concurrentMessage.status).toBe(409);
      expect(concurrentMessage.body.error.code).toBe('GENERATION_IN_PROGRESS');
    } finally {
      releaseGeneration();
    }

    const regenerationResponse = await regeneration;
    const messages = await MessageModel.find({ chatId }).sort({ createdAt: 1 });

    expect(regenerationResponse.status).toBe(200);
    expect(regenerationResponse.text).toContain('event: done');
    expect(messages).toHaveLength(2);
    expect(messages[1].content).toBe('Regenerated answer.');
  });

  it('rejects a concurrent regeneration while another regeneration owns the generation guard', async () => {
    let markGenerationStarted!: () => void;
    let releaseGeneration!: () => void;

    const generationStarted = new Promise<void>((resolve) => {
      markGenerationStarted = resolve;
    });

    const generationGate = new Promise<void>((resolve) => {
      releaseGeneration = resolve;
    });

    const app = scriptedApp(
      [new AIMessage('Original answer.'), new AIMessage('Regenerated answer.')],
      [],
      async (responseIndex) => {
        if (responseIndex === 1) {
          markGenerationStarted();
          await generationGate;
        }
      },
    );

    const token = await register(app, 'concurrent-regenerate@example.com');

    const first = await request(app)
      .post('/api/conversation')
      .set('Authorization', `Bearer ${token}`)
      .send({ content: 'Explain microservices.' });

    const chatId = conversationIdFrom(first.text);

    const regeneration = request(app)
      .post(`/api/conversation/${chatId}/regenerate`)
      .set('Authorization', `Bearer ${token}`)
      .then((response) => response);

    // Wait until the first regeneration has acquired the generation guard and started generating.
    await generationStarted;

    try {
      const concurrentRegeneration = await request(app)
        .post(`/api/conversation/${chatId}/regenerate`)
        .set('Authorization', `Bearer ${token}`);

      expect(concurrentRegeneration.status).toBe(409);
      expect(concurrentRegeneration.body.error.code).toBe('GENERATION_IN_PROGRESS');
    } finally {
      releaseGeneration();
    }

    const regenerationResponse = await regeneration;
    const messages = await MessageModel.find({ chatId }).sort({ createdAt: 1 });

    expect(regenerationResponse.status).toBe(200);
    expect(regenerationResponse.text).toContain('event: done');
    expect(messages).toHaveLength(2);
    expect(messages[1].content).toBe('Regenerated answer.');
  });

  it('does not allow another user to regenerate a conversation', async () => {
    const app = scriptedApp([]);
    await register(app, 'regenerate-owner@example.com');
    const otherToken = await register(app, 'regenerate-other@example.com');
    const user = await UserModel.findOne({ email: 'regenerate-owner@example.com' });
    const chat = await ChatModel.create({ userId: user?._id });

    const response = await request(app)
      .post(`/api/conversation/${chat._id}/regenerate`)
      .set('Authorization', `Bearer ${otherToken}`);

    expect(response.status).toBe(404);
    expect(response.body).toMatchObject({
      success: false,
      error: { code: 'CONVERSATION_NOT_FOUND' },
    });
    expect(await MessageModel.countDocuments({ chatId: chat._id })).toBe(0);
  });

  it('rejects regeneration when the latest message is not a completed assistant answer', async () => {
    const app = scriptedApp([]);
    const token = await register(app, 'invalid-regenerate@example.com');
    const user = await UserModel.findOne({ email: 'invalid-regenerate@example.com' });
    const chat = await ChatModel.create({ userId: user?._id });

    await MessageModel.create({
      chatId: chat._id,
      userId: user?._id,
      role: 'user',
      content: 'Explain microservices.',
    });

    const response = await request(app)
      .post(`/api/conversation/${chat._id}/regenerate`)
      .set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_REGENERATION');
    expect(await MessageModel.countDocuments({ chatId: chat._id })).toBe(1);
  });

  it('rejects regeneration when a newer user message follows the assistant answer', async () => {
    const app = scriptedApp([]);
    const token = await register(app, 'pending-regenerate@example.com');
    const user = await UserModel.findOne({ email: 'pending-regenerate@example.com' });
    const chat = await ChatModel.create({ userId: user?._id });

    await MessageModel.create({
      chatId: chat._id,
      userId: user?._id,
      role: 'user',
      content: 'First question.',
    });

    await MessageModel.create({
      chatId: chat._id,
      userId: user?._id,
      role: 'assistant',
      content: 'First answer.',
    });

    await MessageModel.create({
      chatId: chat._id,
      userId: user?._id,
      role: 'user',
      content: 'Second question.',
    });

    const response = await request(app)
      .post(`/api/conversation/${chat._id}/regenerate`)
      .set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_REGENERATION');
    expect(await MessageModel.countDocuments({ chatId: chat._id })).toBe(3);
  });

  it('rejects regeneration when a newer user message shares the exact same createdAt timestamp', async () => {
    const app = scriptedApp([]);
    const token = await register(app, 'tied-regenerate@example.com');
    const user = await UserModel.findOne({ email: 'tied-regenerate@example.com' });
    const chat = await ChatModel.create({ userId: user?._id });
    const sameTime = new Date('2026-01-01T00:00:00.000Z');
    const id1 = new mongoose.Types.ObjectId('660000000000000000000001');
    const id2 = new mongoose.Types.ObjectId('660000000000000000000002');
    const id3 = new mongoose.Types.ObjectId('660000000000000000000003');

    // Insert out of _id order with identical timestamps to verify the _id tie-breaker deterministically.
    await MessageModel.collection.insertMany([
      {
        _id: id2,
        chatId: chat._id,
        userId: user!._id,
        role: 'assistant',
        content: 'First answer.',
        toolsUsed: [],
        createdAt: sameTime,
        updatedAt: sameTime,
      },
      {
        _id: id3,
        chatId: chat._id,
        userId: user!._id,
        role: 'user',
        content: 'Second question.',
        toolsUsed: [],
        createdAt: sameTime,
        updatedAt: sameTime,
      },
      {
        _id: id1,
        chatId: chat._id,
        userId: user!._id,
        role: 'user',
        content: 'First question.',
        toolsUsed: [],
        createdAt: sameTime,
        updatedAt: sameTime,
      },
    ]);

    const response = await request(app)
      .post(`/api/conversation/${chat._id}/regenerate`)
      .set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_REGENERATION');
    expect(await MessageModel.countDocuments({ chatId: chat._id })).toBe(3);
  });

  it('streams tool lifecycle events and persists tools used', async () => {
    const app = scriptedApp(
      [
        new AIMessage({
          content: '',
          tool_calls: [
            {
              name: 'calculator',
              args: { expression: '18 * 2499 / 100' },
              id: 'tool-call',
              type: 'tool_call',
            },
          ],
        }),
        new AIMessage('The result is 449.82.'),
      ],
      [new AIMessage('Percentage Calculation')],
    );

    const token = await register(app, 'tool@example.com');
    const response = await request(app)
      .post('/api/conversation')
      .set('Authorization', `Bearer ${token}`)
      .send({ content: 'Calculate 18% of 2499.' });
    const assistant = await MessageModel.findOne({ chatId: conversationIdFrom(response.text), role: 'assistant' });

    expect(response.text).toContain('event: tool\ndata: {"name":"calculator","status":"started"}');
    expect(response.text).toContain('event: tool\ndata: {"name":"calculator","status":"finished"}');
    expect(response.text).toContain('"toolsUsed":["calculator"]');
    expect(assistant?.toolsUsed).toEqual(['calculator']);
  });

  it('rejects an empty message or an invalid conversation id before beginning the SSE stream', async () => {
    const app = createApp();
    const token = await register(app, 'empty@example.com');
    const empty = await request(app).post('/api/conversation').set('Authorization', `Bearer ${token}`)
      .send({ content: '   ' });
    const badId = await request(app).post('/api/conversation').set('Authorization', `Bearer ${token}`)
      .send({ content: 'Hello', conversationId: 'not-an-id' });

    expect(empty.status).toBe(400);
    expect(empty.body.error.code).toBe('VALIDATION_ERROR');
    expect(badId.status).toBe(400);
    expect(badId.body.error.details).toContainEqual({
      field: 'conversationId',
      message: 'Invalid conversation id',
    });
    expect(await ChatModel.countDocuments()).toBe(0);
  });

  it('updates conversation activity when the assistant reply fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const app = scriptedApp([]);
    const token = await register(app, 'failed-reply@example.com');
    const user = await UserModel.findOne({ email: 'failed-reply@example.com' });

    const chat = await ChatModel.create({
      userId: user!._id,
      title: 'Existing conversation',
    });

    const oldUpdatedAt = new Date('2020-01-01T00:00:00.000Z');

    await ChatModel.updateOne(
      { _id: chat._id },
      { $set: { updatedAt: oldUpdatedAt } },
      { timestamps: false },
    );

    const response = await request(app)
      .post('/api/conversation')
      .set('Authorization', `Bearer ${token}`)
      .send({
        content: 'Hello, assistant!',
        conversationId: chat._id.toString(),
      });

    const updatedChat = await ChatModel.findById(chat._id);

    expect(response.text).toContain('event: error');
    expect(updatedChat).not.toBeNull();
    expect(updatedChat!.updatedAt.getTime()).toBeGreaterThan(oldUpdatedAt.getTime());
  });

  it('branches a conversation through the selected message', async () => {
    const app = scriptedApp([]);
    const token = await register(app, 'branch@example.com');
    const user = await UserModel.findOne({ email: 'branch@example.com' });

    const chat = await ChatModel.create({
      userId: user!._id,
      title: 'Project discussion',
    });

    const firstTime = new Date('2026-01-01T10:00:00Z');

    const messages = await MessageModel.create([
      {
        chatId: chat._id,
        userId: user!._id,
        role: 'user',
        content: 'First message',
        createdAt: firstTime,
      },
      {
        chatId: chat._id,
        userId: user!._id,
        role: 'assistant',
        content: 'Second message',
        createdAt: new Date(firstTime.getTime() + 1000),
      },
      {
        chatId: chat._id,
        userId: user!._id,
        role: 'user',
        content: 'Third message',
        createdAt: new Date(firstTime.getTime() + 2000),
      },
    ]);

    const response = await request(app)
      .post(`/api/conversation/${chat._id}/messages/${messages[1]._id}/branch`)
      .set('Authorization', `Bearer ${token}`);

    const branchId = response.body.data.conversation?.id;
    const branchMessages = await MessageModel.find({ chatId: branchId })
      .sort({ createdAt: 1, _id: 1 });
    const originalMessages = await MessageModel.find({ chatId: chat._id });

    expect(response.status).toBe(201);
    expect(response.body.data.conversation.title).toBe('Project discussion (branch)');
    expect(branchMessages.map((message) => message.content)).toEqual([
      'First message',
      'Second message',
    ]);
    const originalIds = new Set(messages.map((message) => message._id.toString()));

    expect(branchMessages.every((message) => !originalIds.has(message._id.toString()))).toBe(true);
    expect(originalMessages).toHaveLength(3);
  });

  it('branches long conversations without skipping messages', async () => {
    const app = scriptedApp([]);
    const token = await register(app, 'branch-long@example.com');
    const user = await UserModel.findOne({ email: 'branch-long@example.com' });

    const chat = await ChatModel.create({
      userId: user!._id,
      title: 'Long conversation',
    });

    const firstTime = new Date('2026-01-01T10:00:00Z');
    const messages = await MessageModel.create(
      Array.from({ length: 205 }, (_, index) => ({
        chatId: chat._id,
        userId: user!._id,
        role: index % 2 === 0 ? 'user' as const : 'assistant' as const,
        content: `Message ${index + 1}`,
        createdAt: new Date(firstTime.getTime() + index * 1000),
      })),
    );

    const selectedMessage = messages[204];

    const response = await request(app)
      .post(`/api/conversation/${chat._id}/messages/${selectedMessage._id}/branch`)
      .set('Authorization', `Bearer ${token}`);

    const branchMessages = await MessageModel.find({
      chatId: response.body.data.conversation?.id,
    }).sort({ createdAt: 1, _id: 1 });

    expect(response.status).toBe(201);
    expect(branchMessages).toHaveLength(205);
    expect(branchMessages.map((message) => message.content)).toEqual(
      messages.map((message) => message.content),
    );
  });

  it('does not allow another user to branch a conversation', async () => {
    const app = scriptedApp([]);
    await register(app, 'branch-owner@example.com');
    const otherToken = await register(app, 'branch-other@example.com');
    const owner = await UserModel.findOne({ email: 'branch-owner@example.com' });

    const chat = await ChatModel.create({ userId: owner!._id });
    const message = await MessageModel.create({
      chatId: chat._id,
      userId: owner!._id,
      role: 'user',
      content: 'Private message',
    });

    const response = await request(app)
      .post(`/api/conversation/${chat._id}/messages/${message._id}/branch`)
      .set('Authorization', `Bearer ${otherToken}`);

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('CONVERSATION_NOT_FOUND');
    expect(await ChatModel.countDocuments()).toBe(1);
    expect(await MessageModel.countDocuments()).toBe(1);
  });

  it('rejects a message that does not belong to the conversation', async () => {
    const app = scriptedApp([]);
    const token = await register(app, 'branch-invalid@example.com');
    const user = await UserModel.findOne({ email: 'branch-invalid@example.com' });

    const firstChat = await ChatModel.create({ userId: user!._id });
    const secondChat = await ChatModel.create({ userId: user!._id });

    const message = await MessageModel.create({
      chatId: secondChat._id,
      userId: user!._id,
      role: 'user',
      content: 'Different conversation',
    });

    const response = await request(app)
      .post(`/api/conversation/${firstChat._id}/messages/${message._id}/branch`)
      .set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('MESSAGE_NOT_FOUND');
    expect(await ChatModel.countDocuments()).toBe(2);
  });

  it('persists and streams exact token usage when usage_metadata is present', async () => {
    const app = scriptedApp(
      [
        new AIMessage({
          content: 'The answer is 42.',
          usage_metadata: {
            input_tokens: 12,
            output_tokens: 5,
            total_tokens: 17,
          },
        }),
      ],
      [new AIMessage('Exact Usage Test')],
    );

    const token = await register(app, 'usage-exact@example.com');
    const response = await request(app)
      .post('/api/conversation')
      .set('Authorization', `Bearer ${token}`)
      .send({ content: 'What is the answer?' });

    const chatId = conversationIdFrom(response.text);
    const messages = await MessageModel.find({ chatId }).sort({ createdAt: 1 });
    const [userMessage, assistantMessage] = messages;

    expect(response.status).toBe(200);
    expect(response.text).toContain('"usage":{"inputTokens":12,"outputTokens":5}');
    expect(userMessage.usage).toBeUndefined();
    expect(assistantMessage.usage).toMatchObject({
      inputTokens: 12,
      outputTokens: 5,
    });
  });

  it('persists and streams estimated token usage when usage_metadata is absent', async () => {
    const replyText = 'Hello without metadata.';
    const app = scriptedApp([new AIMessage(replyText)], [new AIMessage('Estimated Usage Test')]);

    const token = await register(app, 'usage-estimated@example.com');
    const response = await request(app)
      .post('/api/conversation')
      .set('Authorization', `Bearer ${token}`)
      .send({ content: 'Say hello' });

    const chatId = conversationIdFrom(response.text);
    const assistant = await MessageModel.findOne({
      chatId,
      role: 'assistant',
    });

    expect(response.status).toBe(200);
    expect(response.text).toContain('"isEstimated":true');
    expect(assistant?.usage).toMatchObject({
      isEstimated: true,
    });
    expect(assistant?.usage?.outputTokens).toBe(Math.ceil(replyText.length / 4));
  });

  it('aborts an in-flight network tool, stops the model after one call, and saves no assistant message or title on client disconnect', async () => {
    const replyModel = new ScriptedModel([
      new AIMessage({
        content: '',
        tool_calls: [
          {
            name: 'wikipedia_summary',
            args: { topic: 'Alan Turing' },
            id: 'wiki-call-1',
            type: 'tool_call',
          },
        ],
      }),
      new AIMessage('Should never be generated after disconnect.'),
    ]);
    const replySpy = vi.spyOn(replyModel, '_generate');

    const titleModel = new ScriptedModel([new AIMessage('Alan Turing Bio')]);
    const titleSpy = vi.spyOn(titleModel, '_generate');

    const app = createApp({
      buildAgent: (_model, disabledTools) => buildAgent(replyModel, disabledTools),
      buildTitleAgent: () => buildTitleAgent(titleModel),
    });
    const token = await register(app, 'tool-abort@example.com');

    const server = app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => server.once('listening', resolve));
    const { port } = server.address() as AddressInfo;

    const realFetch = globalThis.fetch;
    let toolSignal: AbortSignal | undefined;
    let markToolStarted!: () => void;
    const toolStarted = new Promise<void>((resolve) => {
      markToolStarted = resolve;
    });
    let markToolAborted!: () => void;
    const toolAborted = new Promise<void>((resolve) => {
      markToolAborted = resolve;
    });

    vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith('https://en.wikipedia.org/')) {
        toolSignal = init?.signal ?? undefined;
        markToolStarted();
        return new Promise<Response>((_resolve, reject) => {
          const signal = init?.signal;
          if (signal?.aborted) {
            markToolAborted();
            reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
            return;
          }
          signal?.addEventListener(
            'abort',
            () => {
              markToolAborted();
              reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
            },
            { once: true },
          );
        });
      }
      return realFetch(input, init);
    }));

    try {
      const body = JSON.stringify({ content: 'Tell me about Alan Turing.' });
      const clientReq = http.request({
        hostname: '127.0.0.1',
        port,
        path: '/api/conversation',
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body),
        },
      });
      clientReq.on('error', () => {
        // Expected when the client destroys the socket mid-stream.
      });
      clientReq.write(body);
      clientReq.end();

      await toolStarted;
      clientReq.destroy();

      await Promise.race([
        toolAborted,
        new Promise((_resolve, reject) =>
          setTimeout(() => reject(new Error('Timed out waiting for tool fetch to abort')), 2000),
        ),
      ]);
      await new Promise((resolve) => setTimeout(resolve, 150));

      const chat = await ChatModel.findOne({});
      const messages = await MessageModel.find({ chatId: chat?._id }).sort({ createdAt: 1 });

      expect(toolSignal?.aborted).toBe(true);
      expect(replySpy).toHaveBeenCalledTimes(1);
      expect(titleSpy).not.toHaveBeenCalled();
      expect(messages.map((message) => message.role)).toEqual(['user']);
      expect(chat?.title).toBe('New chat');
    } finally {
      vi.unstubAllGlobals();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('aborts in-flight title generation on client disconnect and writes no fallback title', async () => {
    let titleSignal: AbortSignal | undefined;
    let markTitleStarted!: () => void;
    const titleStarted = new Promise<void>((resolve) => {
      markTitleStarted = resolve;
    });
    let markTitleAborted!: () => void;
    const titleAborted = new Promise<void>((resolve) => {
      markTitleAborted = resolve;
    });

    const titleModel = new ScriptedModel([new AIMessage('Should Never Save')]);
    vi.spyOn(titleModel, '_generate').mockImplementation(async (_messages, options) => {
      titleSignal = options?.signal;
      markTitleStarted();
      await new Promise<void>((_resolve, reject) => {
        const signal = options?.signal;
        if (signal?.aborted) {
          markTitleAborted();
          reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
          return;
        }
        signal?.addEventListener(
          'abort',
          () => {
            markTitleAborted();
            reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
          },
          { once: true },
        );
      });
      throw new Error('unreachable');
    });

    const app = createApp({
      buildAgent: (_model, disabledTools) => buildAgent(new ScriptedModel([new AIMessage('Hello back!')]), disabledTools),
      buildTitleAgent: () => buildTitleAgent(titleModel),
    });
    const token = await register(app, 'title-abort@example.com');

    const server = app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => server.once('listening', resolve));
    const { port } = server.address() as AddressInfo;

    try {
      const body = JSON.stringify({ content: 'Plan a quiet weekend trip to Kyoto.' });
      const clientReq = http.request({
        hostname: '127.0.0.1',
        port,
        path: '/api/conversation',
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body),
        },
      });
      clientReq.on('error', () => {
        // Expected when the client destroys the socket mid-stream.
      });
      clientReq.write(body);
      clientReq.end();

      await titleStarted;
      clientReq.destroy();

      await Promise.race([
        titleAborted,
        new Promise((_resolve, reject) =>
          setTimeout(() => reject(new Error('Timed out waiting for title generation to abort')), 2000),
        ),
      ]);
      await new Promise((resolve) => setTimeout(resolve, 150));

      const chat = await ChatModel.findOne({});
      const messages = await MessageModel.find({ chatId: chat?._id }).sort({ createdAt: 1 });

      expect(titleSignal?.aborted).toBe(true);
      expect(messages.map((message) => message.role)).toEqual(['user', 'assistant']);
      expect(chat?.title).toBe('New chat');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('saves no assistant reply and makes no further model call when disconnecting during a reply to a message with an attachment', async () => {
    const attachmentText = 'Transient attachment notes';
    const replyModel = new ScriptedModel([
      new AIMessage({
        content: '',
        tool_calls: [
          {
            name: 'wikipedia_summary',
            args: { topic: 'Alan Turing' },
            id: 'wiki-attach-1',
            type: 'tool_call',
          },
        ],
      }),
      new AIMessage('Should never be generated after disconnect.'),
    ]);
    const replySpy = vi.spyOn(replyModel, '_generate');

    const titleModel = new ScriptedModel([new AIMessage('Attachment Summary')]);
    const titleSpy = vi.spyOn(titleModel, '_generate');

    const app = createApp({
      buildAgent: (_model, disabledTools, style) => buildAgent(replyModel, disabledTools, style),
      buildTitleAgent: () => buildTitleAgent(titleModel),
    });
    const token = await register(app, 'attachment-abort@example.com');

    const server = app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => server.once('listening', resolve));
    const { port } = server.address() as AddressInfo;

    const realFetch = globalThis.fetch;
    let toolSignal: AbortSignal | undefined;
    let markToolStarted!: () => void;
    const toolStarted = new Promise<void>((resolve) => {
      markToolStarted = resolve;
    });
    let markToolAborted!: () => void;
    const toolAborted = new Promise<void>((resolve) => {
      markToolAborted = resolve;
    });

    vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith('https://en.wikipedia.org/')) {
        toolSignal = init?.signal ?? undefined;
        markToolStarted();
        return new Promise<Response>((_resolve, reject) => {
          const signal = init?.signal;
          if (signal?.aborted) {
            markToolAborted();
            reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
            return;
          }
          signal?.addEventListener(
            'abort',
            () => {
              markToolAborted();
              reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
            },
            { once: true },
          );
        });
      }
      return realFetch(input, init);
    }));

    try {
      const body = JSON.stringify({
        content: 'Summarize this attachment.',
        attachment: { name: 'notes.txt', text: attachmentText },
      });
      const clientReq = http.request({
        hostname: '127.0.0.1',
        port,
        path: '/api/conversation',
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body),
        },
      });
      clientReq.on('error', () => {
        // Expected when the client destroys the socket mid-stream.
      });
      clientReq.write(body);
      clientReq.end();

      await toolStarted;
      clientReq.destroy();

      await Promise.race([
        toolAborted,
        new Promise((_resolve, reject) =>
          setTimeout(() => reject(new Error('Timed out waiting for tool fetch to abort')), 2000),
        ),
      ]);
      await new Promise((resolve) => setTimeout(resolve, 150));

      const chat = await ChatModel.findOne({});
      const messages = await MessageModel.find({ chatId: chat?._id }).sort({ createdAt: 1 });

      expect(toolSignal?.aborted).toBe(true);
      expect(replySpy).toHaveBeenCalledTimes(1);
      expect(
        replySpy.mock.calls[0]?.[0].some(
          (message) =>
            typeof message.content === 'string' &&
            message.content.includes(`<attachment>\n${attachmentText}\n</attachment>`),
        ),
      ).toBe(true);
      expect(titleSpy).not.toHaveBeenCalled();
      expect(messages.map((message) => message.role)).toEqual(['user']);
      expect(messages[0]?.content).toBe('Summarize this attachment.');
      expect(messages[0]?.content).not.toContain(attachmentText);
      expect(chat?.title).toBe('New chat');
    } finally {
      vi.unstubAllGlobals();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('streams a reply with the attachment included in the model history', async () => {
    const generateSpy = vi.spyOn(ScriptedModel.prototype, '_generate');
    const app = scriptedApp([new AIMessage('I read the attached text.')]);
    const token = await register(app, 'attachment-history@example.com');
    const text = 'Notes for the assistant';
    const response = await request(app)
      .post('/api/conversation')
      .set('Authorization', `Bearer ${token}`)
      .send({
        content: 'Summarize this file.',
        attachment: { name: 'notes.TXT', text },
        disabledTools: ['calculator'],
      });
    const chatId = conversationIdFrom(response.text);

    expect(response.status).toBe(200);
    expect((await ChatModel.findById(chatId))?.disabledTools).toEqual(['calculator']);
    expect(response.text).toContain('event: token');
    expect(response.text).toContain('event: done');
    expect(
      generateSpy.mock.calls.some(([messages]) =>
        messages.some(
          (message) => typeof message.content === 'string' && message.content.includes(`<attachment>\n${text}\n</attachment>`),
        ),
      ),
    ).toBe(true);
  });

  it('stores only the original message content when a text file is attached', async () => {
    const app = scriptedApp([new AIMessage('Done.')]);
    const token = await register(app, 'attachment-storage@example.com');
    const text = 'Private file contents';
    const response = await request(app)
      .post('/api/conversation')
      .set('Authorization', `Bearer ${token}`)
      .send({ content: 'Review this file.', attachment: { name: 'private.txt', text } });
    const chatId = conversationIdFrom(response.text);
    const userMessage = await MessageModel.findOne({ chatId, role: 'user' });

    expect(response.status).toBe(200);
    expect(userMessage?.content).toBe('Review this file.');
    expect(userMessage?.content).not.toContain(text);
  });

  it('rejects attachments whose filenames are not plain text files', async () => {
    const app = scriptedApp([]);
    const token = await register(app, 'attachment-type@example.com');
    const response = await request(app)
      .post('/api/conversation')
      .set('Authorization', `Bearer ${token}`)
      .send({ content: 'Review this file.', attachment: { name: 'photo.png', text: 'not an image' } });

    expect(response.status).toBe(400);
    expect(response.body.error.details).toContainEqual({
      field: 'attachment',
      message: 'Only plain text (.txt) files are supported',
    });
  });

  it.each([
    ['missing name', { text: 'file contents' }],
    ['missing text', { name: 'notes.txt' }],
    ['empty object', {}],
    ['null', null],
    ['extra keys', { name: 'notes.txt', text: 'file contents', metadata: 'unexpected' }],
  ])('rejects an invalid attachment object (%s)', async (_description, attachment) => {
    const app = scriptedApp([]);
    const token = await register(app, `attachment-shape-${String(_description).replace(/\s/g, '-')}-@example.com`);
    const response = await request(app)
      .post('/api/conversation')
      .set('Authorization', `Bearer ${token}`)
      .send({ content: 'Review this file.', attachment });

    expect(response.status).toBe(400);
  });

  it.each([
    ['Hindi', 'न'.repeat(21_845)],
    ['emoji', '😀'.repeat(16_384)],
    ['escaped characters', '\n'.repeat(32_768)],
  ])('rejects %s attachment text above the JSON-encoded byte limit', async (_description, text) => {
    const app = scriptedApp([]);
    const token = await register(app, `attachment-bytes-${String(_description).replace(/\s/g, '-')}-@example.com`);
    const response = await request(app)
      .post('/api/conversation')
      .set('Authorization', `Bearer ${token}`)
      .send({ content: 'Review this file.', attachment: { name: 'large.txt', text } });

    expect(response.status).toBe(400);
    expect(response.body.error.details).toContainEqual({
      field: 'attachment',
      message: 'Attachment text must be no larger than 64 KB when JSON-encoded',
    });
  });

  it('rejects attachment text containing a NUL character', async () => {
    const app = scriptedApp([]);
    const token = await register(app, 'attachment-nul@example.com');
    const response = await request(app)
      .post('/api/conversation')
      .set('Authorization', `Bearer ${token}`)
      .send({ content: 'Review this file.', attachment: { name: 'nul.txt', text: 'before\u0000after' } });

    expect(response.status).toBe(400);
    expect(response.body.error.details).toContainEqual({
      field: 'attachment',
      message: 'Attachment text must not contain a NUL character',
    });
  });
});
