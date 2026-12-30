import { AIMessage } from '@langchain/core/messages';
import express from 'express';
import { Types } from 'mongoose';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { buildAgent } from './agent/agent.js';
import { HISTORY_WINDOW, PROMPT_MESSAGE_LIMIT, buildSummaryAgent } from './agent/summaryAgent.js';
import { buildTitleAgent } from './agent/titleAgent.js';
import { ChatController } from './controller/chat.controller.js';
import { errorMiddleware } from './middleware/error.middleware.js';
import { createChatRouter } from './routes/chat.routes.js';
import { ScriptedModel } from './test/scriptedModel.js';
import { createAccessToken } from './utils/tokens.js';

const USER_ID = new Types.ObjectId().toString();
const CHAT_ID = new Types.ObjectId();
const bearer = `Bearer ${createAccessToken(USER_ID)}`;

/** Builds a controller with in-memory chat and message stores and scripted models. */
function setup(options: { existingMessages: number; summary?: string; summaryReply?: string | Error }) {
  const stored = Array.from({ length: options.existingMessages }, (_, index) => ({
    _id: new Types.ObjectId(),
    role: index % 2 === 0 ? ('user' as const) : ('assistant' as const),
    content: `old ${index + 1}`,
    createdAt: new Date(1_700_000_000_000 + index * 1000),
  }));
  const chat: Record<string, unknown> = { _id: CHAT_ID, title: 'Existing chat', summary: options.summary };
  const chats = {
    create: vi.fn(),
    findByIdForUser: vi.fn(async () => chat),
    touch: vi.fn(async () => undefined),
    updateTitle: vi.fn(),
    saveSummary: vi.fn(async (_chatId: string, _input: unknown) => true),
  };
  const messages = {
    create: vi.fn(async (input: { role: 'user' | 'assistant'; content: string }) => {
      const message = {
        _id: new Types.ObjectId(),
        createdAt: new Date(1_800_000_000_000 + stored.length * 1000),
        ...input,
      };
      stored.push(message);
      return message;
    }),
    findRecentForChat: vi.fn(async (_chatId: string, limit: number) => stored.slice(-limit)),
    countAfter: vi.fn(async () => stored.length),
    listAfter: vi.fn(async (_chatId: string, _after: unknown, limit: number) => stored.slice(0, limit)),
  };
  const mainModel = new ScriptedModel([new AIMessage('The reply')]);
  const summaryModel = new ScriptedModel([new AIMessage('New summary')]);
  const summaryAgent =
    options.summaryReply instanceof Error
      ? buildSummaryAgent(new ScriptedModel([]))
      : buildSummaryAgent(summaryModel);
  const controller = new ChatController(
    () => buildAgent(mainModel),
    () => buildTitleAgent(new ScriptedModel([])),
    () => summaryAgent,
    chats as never,
    messages as never,
  );
  const app = express();
  app.use(express.json());
  app.use('/api/conversation', createChatRouter(controller));
  app.use(errorMiddleware);
  const send = () =>
    request(app)
      .post('/api/conversation')
      .set('Authorization', bearer)
      .send({ content: 'new question', conversationId: CHAT_ID.toString() });
  return { send, chats, messages, mainModel, summaryModel };
}

const promptTexts = (model: ScriptedModel) =>
  model.calls[0].map((message) =>
    typeof message.content === 'string' ? message.content : JSON.stringify(message.content),
  );

describe('chat replies with summaries', () => {
  it('sends a short chat exactly as before, with no summary and no summary job', async () => {
    const { send, messages, mainModel, chats } = setup({ existingMessages: 6 });

    const response = await send();

    expect(response.text).toContain('event: done');
    expect(messages.findRecentForChat).toHaveBeenCalledWith(
      CHAT_ID.toString(),
      PROMPT_MESSAGE_LIMIT,
      undefined,
    );
    const texts = promptTexts(mainModel);
    expect(texts.some((text) => text.includes('Untrusted summary'))).toBe(false);
    expect(texts.filter((text) => text.startsWith('old ') || text === 'new question')).toHaveLength(7);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(chats.saveSummary).not.toHaveBeenCalled();
  });

  it('puts the saved summary, labeled as untrusted, before the recent messages', async () => {
    const { send, mainModel } = setup({ existingMessages: 25, summary: 'User likes tea' });

    await send();

    const texts = promptTexts(mainModel);
    const summaryIndex = texts.findIndex((text) => text.includes('Untrusted summary'));
    expect(texts[summaryIndex]).toContain('User likes tea');
    expect(summaryIndex).toBeLessThan(texts.indexOf('old 1'));
    expect(texts[0]).toContain('Use a tool whenever'); // the server's base system prompt is still first
  });

  it('finishes the reply, then updates the summary in the background', async () => {
    const { send, chats, summaryModel } = setup({
      existingMessages: HISTORY_WINDOW + 14,
      summaryReply: 'New summary',
    });

    const response = await send();

    expect(response.text).toContain('event: done');
    await vi.waitFor(() => expect(chats.saveSummary).toHaveBeenCalledTimes(1));
    expect(summaryModel.calls).toHaveLength(1);
    expect(chats.saveSummary.mock.calls[0][1]).toMatchObject({ summary: 'New summary' });
  });

  it('still delivers the reply when the summary update fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { send, chats } = setup({ existingMessages: HISTORY_WINDOW + 14, summaryReply: new Error('boom') });

    const response = await send();

    expect(response.status).toBe(200);
    expect(response.text).toContain('event: done');
    await vi.waitFor(() =>
      expect(console.error).toHaveBeenCalledWith('Chat summary update failed; keeping the previous summary.'),
    );
    expect(chats.saveSummary).not.toHaveBeenCalled();
  });

  it('discloses omitted unsummarized messages when a long backlog exceeds PROMPT_MESSAGE_LIMIT', async () => {
    const { send, mainModel, messages } = setup({
      existingMessages: PROMPT_MESSAGE_LIMIT + 20,
      summary: 'Earlier summary',
    });

    const response = await send();

    expect(response.status).toBe(200);
    expect(response.text).toContain('event: done');
    expect(messages.countAfter).toHaveBeenCalled();
    const texts = promptTexts(mainModel);
    const context = texts.find((text) => text.includes('Untrusted summary'));
    expect(context).toContain('21 older unsummarized message(s) were omitted');
  });

  it('enforces the global per-process concurrency limit on background summaries', async () => {
    const stored = Array.from({ length: HISTORY_WINDOW + 14 }, (_, index) => ({
      _id: new Types.ObjectId(),
      role: index % 2 === 0 ? ('user' as const) : ('assistant' as const),
      content: `old ${index + 1}`,
      createdAt: new Date(1_700_000_000_000 + index * 1000),
    }));
    const chat: Record<string, unknown> = { _id: CHAT_ID, title: 'Existing chat' };
    const chats = {
      create: vi.fn(),
      findByIdForUser: vi.fn(async () => chat),
      touch: vi.fn(async () => undefined),
      updateTitle: vi.fn(),
      claimSummaryLease: vi.fn(async () => true),
      releaseSummaryLease: vi.fn(async () => undefined),
      saveSummary: vi.fn(async () => true),
    };
    let releaseSummary!: () => void;
    const summaryGate = new Promise<void>((resolve) => {
      releaseSummary = resolve;
    });
    const messages = {
      create: vi.fn(async (input: { role: 'user' | 'assistant'; content: string }) => {
        const message = {
          _id: new Types.ObjectId(),
          createdAt: new Date(1_800_000_000_000 + stored.length * 1000),
          ...input,
        };
        stored.push(message);
        return message;
      }),
      findRecentForChat: vi.fn(async (_chatId: string, limit: number) => stored.slice(-limit)),
      countAfter: vi.fn(async () => stored.length),
      listAfter: vi.fn(async (_chatId: string, _after: unknown, limit: number) => {
        await summaryGate;
        return stored.slice(0, limit);
      }),
    };
    const controller = new ChatController(
      () => buildAgent(new ScriptedModel([new AIMessage('Reply')])),
      () => buildTitleAgent(new ScriptedModel([])),
      () => buildSummaryAgent(new ScriptedModel([new AIMessage('Summary')])),
      chats as never,
      messages as never,
      1,
    );
    const app = express();
    app.use(express.json());
    app.use('/api/conversation', createChatRouter(controller));
    app.use(errorMiddleware);

    await request(app)
      .post('/api/conversation')
      .set('Authorization', bearer)
      .send({ content: 'first', conversationId: CHAT_ID.toString() });
    await vi.waitFor(() => expect(chats.claimSummaryLease).toHaveBeenCalledTimes(1));

    await request(app)
      .post('/api/conversation')
      .set('Authorization', bearer)
      .send({ content: 'second', conversationId: CHAT_ID.toString() });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(chats.claimSummaryLease).toHaveBeenCalledTimes(1);

    releaseSummary();
    await vi.waitFor(() => expect(chats.saveSummary).toHaveBeenCalledTimes(1));
  });

  it('preserves earlier messages in a short chat even when a large attachment exceeds PROMPT_TOKEN_BUDGET', async () => {
    const { mainModel, messages } = setup({ existingMessages: 4 });
    const summaryAgent = buildSummaryAgent(new ScriptedModel([]));
    const chats = {
      create: vi.fn(),
      findByIdForUser: vi.fn(async () => ({ _id: CHAT_ID, title: 'Existing chat' })),
      touch: vi.fn(async () => undefined),
      updateTitle: vi.fn(),
      saveSummary: vi.fn(async () => true),
    };
    const controller = new ChatController(
      () => buildAgent(mainModel),
      () => buildTitleAgent(new ScriptedModel([])),
      () => summaryAgent,
      chats as never,
      messages as never,
    );
    const app = express();
    app.use(express.json({ limit: '100kb' }));
    app.use('/api/conversation', createChatRouter(controller));
    app.use(errorMiddleware);

    const response = await request(app)
      .post('/api/conversation')
      .set('Authorization', bearer)
      .send({
        content: 'summarize this file',
        conversationId: CHAT_ID.toString(),
        attachment: { name: 'notes.txt', text: 'a'.repeat(30_000) },
      });

    expect(response.status).toBe(200);
    expect(response.text).toContain('event: done');
    const texts = promptTexts(mainModel);
    expect(texts.some((text) => text.includes('old 1'))).toBe(true);
    expect(texts.some((text) => text.includes('old 4'))).toBe(true);
    expect(texts.some((text) => text.includes('omitted'))).toBe(false);
    expect(texts.some((text) => text.includes('notes.txt'))).toBe(true);
  });

  it('includes the saved summary when regenerating a long chat while excluding the old answer', async () => {
    const stored = Array.from({ length: 24 }, (_, index) => ({
      _id: new Types.ObjectId(),
      role: index % 2 === 0 ? ('user' as const) : ('assistant' as const),
      content: `msg ${index + 1}`,
      createdAt: new Date(1_700_000_000_000 + index * 1000),
    }));
    const chat = {
      _id: CHAT_ID,
      title: 'Long chat',
      summary: 'Earlier preference: concise answers',
      summaryThroughMessageId: stored[3]._id,
      summaryThroughCreatedAt: stored[3].createdAt,
    };
    const chats = {
      findByIdForUser: vi.fn(async () => chat),
      touch: vi.fn(async () => undefined),
    };
    const messages = {
      findRecentForChat: vi.fn(async (_chatId: string, limit: number) => stored.slice(-limit)),
      updateAssistantForRegeneration: vi.fn(async (input: { messageId: string; content: string; toolsUsed: string[] }) => ({
        _id: new Types.ObjectId(input.messageId),
        content: input.content,
        toolsUsed: input.toolsUsed,
      })),
    };
    const mainModel = new ScriptedModel([new AIMessage('Regenerated reply')]);
    const controller = new ChatController(
      () => buildAgent(mainModel),
      () => buildTitleAgent(new ScriptedModel([])),
      () => buildSummaryAgent(new ScriptedModel([])),
      chats as never,
      messages as never,
    );
    const app = express();
    app.use(express.json());
    app.use('/api/conversation', createChatRouter(controller));
    app.use(errorMiddleware);

    const response = await request(app)
      .post(`/api/conversation/${CHAT_ID.toString()}/regenerate`)
      .set('Authorization', bearer);

    expect(response.status).toBe(200);
    expect(response.text).toContain('event: done');
    expect(messages.findRecentForChat).toHaveBeenCalledWith(
      CHAT_ID.toString(),
      HISTORY_WINDOW + 1,
      { id: stored[3]._id.toString(), createdAt: stored[3].createdAt },
    );
    const texts = promptTexts(mainModel);
    const summaryIndex = texts.findIndex((text) => text.includes('Untrusted summary'));
    expect(summaryIndex).toBeGreaterThan(-1);
    expect(texts[summaryIndex]).toContain('Earlier preference: concise answers');
    expect(texts.some((text) => text === 'msg 23')).toBe(true);
    expect(texts.some((text) => text === 'msg 24')).toBe(false);
  });
});
