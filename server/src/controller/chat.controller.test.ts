import { EventEmitter } from 'node:events';
import { AIMessageChunk } from '@langchain/core/messages';
import type { Request, Response } from 'express';
import mongoose from 'mongoose';
import { describe, expect, it, vi } from 'vitest';
import type { buildAgent } from '../agent/agent.js';
import type { SummaryAgent } from '../agent/summaryAgent.js';
import type { TitleAgent } from '../agent/titleAgent.js';
import type { ChatDAO } from '../DAO/chat.dao.js';
import type { MessageDAO } from '../DAO/message.dao.js';
import { DEFAULT_CHAT_TITLE } from '../models/chat.model.js';
import { sendMessageValidators } from '../validators/chat.validators.js';
import { ChatController } from './chat.controller.js';

type Agent = ReturnType<typeof buildAgent>;

class FakeResponse extends EventEmitter {
  statusCode = 200;
  headers: Record<string, string> = {};
  destroyed = false;
  writableEnded = false;
  chunks: string[] = [];
  flushed = false;
  private readonly onWrite?: (chunk: string) => void;

  constructor(onWrite?: (chunk: string) => void) {
    super();
    this.onWrite = onWrite;
  }

  status(code: number) {
    this.statusCode = code;
    return this;
  }

  set(headers: Record<string, string>) {
    Object.assign(this.headers, headers);
    return this;
  }

  flushHeaders() {
    this.flushed = true;
  }

  write(chunk: string) {
    this.chunks.push(chunk);
    this.onWrite?.(chunk);
    return true;
  }

  end() {
    this.writableEnded = true;
    return this;
  }

  disconnect() {
    this.destroyed = true;
    this.emit('close');
  }
}

async function makeRequest(content: string, userId: string) {
  const req = {
    body: { content },
    userId,
  } as unknown as Request;
  for (const validator of sendMessageValidators) {
    await validator.run(req);
  }
  return req;
}

describe('ChatController sendMessage abort handling', () => {
  it('aborts the signal and does not save an assistant message when a client disconnects mid-stream and the agent stops quietly', async () => {
    const userId = new mongoose.Types.ObjectId().toString();
    const chatId = new mongoose.Types.ObjectId();
    const createMessage = vi.fn().mockImplementation(async (input: { role: 'user' | 'assistant'; content: string }) => ({
      _id: new mongoose.Types.ObjectId(),
      chatId,
      userId: new mongoose.Types.ObjectId(userId),
      role: input.role,
      content: input.content,
    }));

    const chats = {
      create: vi.fn().mockResolvedValue({ _id: chatId, title: DEFAULT_CHAT_TITLE }),
      touch: vi.fn().mockResolvedValue(undefined),
    } as unknown as ChatDAO;

    const messages = {
      create: createMessage,
      findRecentForChat: vi.fn().mockResolvedValue([{ role: 'user', content: 'Hello' }]),
      findFirstUserMessage: vi.fn().mockResolvedValue({ content: 'Hello' }),
    } as unknown as MessageDAO;

    let capturedSignal: AbortSignal | undefined;
    const fakeAgent = {
      stream: vi.fn(async (_input: unknown, options?: { signal?: AbortSignal }) => {
        capturedSignal = options?.signal;
        return (async function* () {
          yield [new AIMessageChunk('Partial ')];
          await new Promise<void>((resolve) => {
            if (options?.signal?.aborted) {
              resolve();
              return;
            }
            options?.signal?.addEventListener('abort', () => resolve(), { once: true });
          });
          // Stop quietly on abort without throwing.
        })();
      }),
    } as unknown as Agent;

    const titleAgent = {} as TitleAgent;
    const controller = new ChatController(
      () => fakeAgent,
      () => titleAgent,
      () => ({ invoke: vi.fn() }) as unknown as SummaryAgent,
      chats,
      messages,
    );

    let disconnected = false;
    const res = new FakeResponse((chunk) => {
      if (!disconnected && chunk.includes('event: token')) {
        disconnected = true;
        res.disconnect();
      }
    });
    const req = await makeRequest('Hello', userId);

    await controller.sendMessage(req, res as unknown as Response, vi.fn());

    expect(capturedSignal?.aborted).toBe(true);
    expect(createMessage).toHaveBeenCalledTimes(1);
    expect(createMessage).toHaveBeenCalledWith(expect.objectContaining({ role: 'user', content: 'Hello' }));
    expect(res.chunks.join('')).not.toContain('event: done');
  });

  it('does not complete or save generation when a client disconnects before the close listener is registered', async () => {
    const userId = new mongoose.Types.ObjectId().toString();
    const chatId = new mongoose.Types.ObjectId();
    const createMessage = vi.fn().mockImplementation(async (input: { role: 'user' | 'assistant'; content: string }) => ({
      _id: new mongoose.Types.ObjectId(),
      chatId,
      userId: new mongoose.Types.ObjectId(userId),
      role: input.role,
      content: input.content,
    }));

    const res = new FakeResponse();

    const chats = {
      create: vi.fn().mockResolvedValue({ _id: chatId, title: DEFAULT_CHAT_TITLE }),
      touch: vi.fn().mockResolvedValue(undefined),
    } as unknown as ChatDAO;

    const messages = {
      create: createMessage,
      findRecentForChat: vi.fn().mockImplementation(async () => {
        // Client disconnects during the DB calls, before res.on('close', onClose) is registered.
        res.disconnect();
        return [{ role: 'user', content: 'Hello' }];
      }),
      findFirstUserMessage: vi.fn().mockResolvedValue({ content: 'Hello' }),
    } as unknown as MessageDAO;

    const streamSpy = vi.fn(async () => {
      return (async function* () {
        yield [new AIMessageChunk('Full answer')];
      })();
    });
    const fakeAgent = { stream: streamSpy } as unknown as Agent;
    const titleAgent = {} as TitleAgent;

    const controller = new ChatController(
      () => fakeAgent,
      () => titleAgent,
      () => ({ invoke: vi.fn() }) as unknown as SummaryAgent,
      chats,
      messages,
    );

    const req = await makeRequest('Hello', userId);
    await controller.sendMessage(req, res as unknown as Response, vi.fn());

    expect(streamSpy).not.toHaveBeenCalled();
    expect(createMessage).toHaveBeenCalledTimes(1);
    expect(createMessage).toHaveBeenCalledWith(expect.objectContaining({ role: 'user', content: 'Hello' }));
    expect(res.chunks.join('')).not.toContain('event: done');
  });

  it('does not start title generation if the client disconnects while saving the completed assistant message', async () => {
    const userId = new mongoose.Types.ObjectId().toString();
    const chatId = new mongoose.Types.ObjectId();
    const res = new FakeResponse();

    const createMessage = vi.fn().mockImplementation(async (input: { role: 'user' | 'assistant'; content: string }) => {
      if (input.role === 'assistant') {
        res.disconnect();
      }
      return {
        _id: new mongoose.Types.ObjectId(),
        chatId,
        userId: new mongoose.Types.ObjectId(userId),
        role: input.role,
        content: input.content,
      };
    });

    const updateTitleIfCurrent = vi.fn();
    const chats = {
      create: vi.fn().mockResolvedValue({ _id: chatId, title: DEFAULT_CHAT_TITLE }),
      touch: vi.fn().mockResolvedValue(undefined),
      updateTitleIfCurrent,
    } as unknown as ChatDAO;

    const findFirstUserMessage = vi.fn().mockResolvedValue({ content: 'Hello' });
    const messages = {
      create: createMessage,
      findRecentForChat: vi.fn().mockResolvedValue([{ role: 'user', content: 'Hello' }]),
      findFirstUserMessage,
    } as unknown as MessageDAO;

    const fakeAgent = {
      stream: vi.fn(async () =>
        (async function* () {
          yield [new AIMessageChunk('Completed answer')];
        })(),
      ),
    } as unknown as Agent;

    const titleInvoke = vi.fn();
    const titleAgent = { invoke: titleInvoke } as unknown as TitleAgent;

    const controller = new ChatController(
      () => fakeAgent,
      () => titleAgent,
      () => ({ invoke: vi.fn() }) as unknown as SummaryAgent,
      chats,
      messages,
    );

    const req = await makeRequest('Hello', userId);
    await controller.sendMessage(req, res as unknown as Response, vi.fn());

    expect(createMessage).toHaveBeenCalledTimes(2);
    expect(findFirstUserMessage).not.toHaveBeenCalled();
    expect(titleInvoke).not.toHaveBeenCalled();
    expect(updateTitleIfCurrent).not.toHaveBeenCalled();
  });
});
