import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { AIMessage } from '@langchain/core/messages';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';
import { buildAgent } from './agent/agent.js';
import { buildTitleAgent } from './agent/titleAgent.js';
import { createApp } from './app.js';
import { ChatModel } from './models/chat.model.js';
import { MessageModel } from './models/message.model.js';
import { UserModel } from './models/user.model.js';
import { ScriptedModel } from './test/scriptedModel.js';

let mongo: MongoMemoryServer;

/** Creates an app whose reply and title agents return scripted messages. */
function scriptedApp(replies: AIMessage[], titles: AIMessage[] = []) {
  return createApp({
    buildAgent: (_model, disabledTools) => buildAgent(new ScriptedModel(replies), disabledTools),
    buildTitleAgent: () => buildTitleAgent(new ScriptedModel(titles)),
  });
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
    await Promise.all([ChatModel.deleteMany({}), MessageModel.deleteMany({}), UserModel.deleteMany({})]);
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongo.stop();
  });

  it('saves initial tool settings and uses the saved settings on later replies', async () => {
    const settings: string[][] = [];
    const app = createApp({
      buildAgent: (_model, disabledTools = []) => {
        settings.push([...disabledTools]);
        return buildAgent(new ScriptedModel(Array.from({ length: 4 }, () => new AIMessage('Hello'))), disabledTools);
      },
      buildTitleAgent: () => buildTitleAgent(new ScriptedModel([new AIMessage('Greeting'), new AIMessage('Another')])),
    });
    const token = await register(app, 'tool-settings@example.com');
    const first = await request(app).post('/api/conversation').set('Authorization', `Bearer ${token}`)
      .send({ content: 'Hi', disabledTools: ['calculator'] });
    const chatId = conversationIdFrom(first.text);
    expect(first.status).toBe(200);
    expect((await ChatModel.findById(chatId))?.disabledTools).toEqual(['calculator']);
    const other = await request(app).post('/api/conversation').set('Authorization', `Bearer ${token}`)
      .send({ content: 'Another chat' });
    const otherChatId = conversationIdFrom(other.text);
    expect((await ChatModel.findById(otherChatId))?.disabledTools).toEqual([]);

    const updated = await request(app).patch(`/api/conversation/${chatId}/tools`)
      .set('Authorization', `Bearer ${token}`).send({ disabledTools: ['current_time'] });
    expect(updated.status).toBe(200);
    expect(updated.body.data.conversation.disabledTools).toEqual(['current_time']);
    const second = await request(app).post('/api/conversation').set('Authorization', `Bearer ${token}`)
      .send({ content: 'Again', conversationId: chatId });
    const continuedOther = await request(app).post('/api/conversation').set('Authorization', `Bearer ${token}`)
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
    const invalid = await request(app).patch(`/api/conversation/${chat._id}/tools`)
      .set('Authorization', `Bearer ${otherToken}`).send({ disabledTools: ['unknown_tool'] });
    const forbidden = await request(app).patch(`/api/conversation/${chat._id}/tools`)
      .set('Authorization', `Bearer ${otherToken}`).send({ disabledTools: ['calculator'] });
    const invalidStart = await request(app).post('/api/conversation')
      .set('Authorization', `Bearer ${otherToken}`).send({ content: 'Hi', disabledTools: ['unknown_tool'] });
    expect(invalid.status).toBe(400);
    expect(invalidStart.status).toBe(400);
    expect(forbidden.status).toBe(404);
    expect((await ChatModel.findById(chat._id))?.disabledTools).toEqual([]);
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
    expect(response.text).toMatch(/^event: conversation\ndata: \{"conversationId":"[a-f0-9]{24}","title":"New chat"\}/);
    expect(response.text).toContain('event: token');
    expect(response.text).toContain('event: done');
    expect(response.text).toContain(`event: title\ndata: {"conversationId":"${chatId}","title":"The Ultimate Answer"}`);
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
    const app = scriptedApp([new AIMessage('Hi!'), new AIMessage('Still here.')], [new AIMessage('Friendly Greeting')]);
    const token = await register(app, 'continue@example.com');
    const first = await request(app).post('/api/conversation').set('Authorization', `Bearer ${token}`)
      .send({ content: 'Hello' });
    const chatId = conversationIdFrom(first.text);
    const second = await request(app).post('/api/conversation').set('Authorization', `Bearer ${token}`)
      .send({ content: 'Are you there?', conversationId: chatId });
    const messages = await MessageModel.find({ chatId }).sort({ createdAt: 1 });

    expect(second.status).toBe(200);
    expect(second.text).toContain(`event: conversation\ndata: {"conversationId":"${chatId}","title":"Friendly Greeting"}`);
    expect(second.text).not.toContain('event: title');
    expect(messages.map((message) => message.content)).toEqual(['Hello', 'Hi!', 'Are you there?', 'Still here.']);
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
    expect(get.body.data.conversation).toMatchObject({ id: chatId, title: 'Greeting' });
    expect(messages.body.data.messages).toHaveLength(2);
    expect(hidden.status).toBe(404);
    expect(hidden.body.error.code).toBe('CONVERSATION_NOT_FOUND');
    expect(hijack.status).toBe(404);
    expect(hijack.body.error.code).toBe('CONVERSATION_NOT_FOUND');
    expect(await MessageModel.countDocuments({ content: 'Let me in' })).toBe(0);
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
    const titleSpy = vi.spyOn(titleModel, '_generate').mockImplementation(async (messages, options, runManager) => {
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
    expect(badId.body.error.details).toContainEqual({ field: 'conversationId', message: 'Invalid conversation id' });
    expect(await ChatModel.countDocuments()).toBe(0);
  });

    it('updates conversation activity when the assistant reply fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const app = scriptedApp([]);
    const token = await register(app, 'failed-reply@example.com');

    const user = await UserModel.findOne({ email: 'failed-reply@example.com' });
    const chat = await ChatModel.create({
      userId: user?._id,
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
    const assistant = await MessageModel.findOne({ chatId, role: 'assistant' });

    expect(response.status).toBe(200);
    expect(response.text).toContain('"isEstimated":true');
    expect(assistant?.usage).toMatchObject({
      isEstimated: true,
    });
    expect(assistant?.usage?.outputTokens).toBe(Math.ceil(replyText.length / 4));
  });
});
