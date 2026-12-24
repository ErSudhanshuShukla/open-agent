import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose, { Types } from 'mongoose';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MessageModel } from '../models/message.model.js';
import { MessageDAO } from './message.dao.js';

let mongoServer: MongoMemoryServer;
const dao = new MessageDAO();

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
  await MessageModel.syncIndexes();
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongoServer.stop();
});

beforeEach(async () => {
  await MessageModel.deleteMany({});
});

describe('MessageDAO deterministic ordering', () => {
  it('defines the compound index covering chatId, createdAt, and _id', async () => {
    const indexes = await MessageModel.collection.indexes();
    const hasOrderingIndex = indexes.some(
      (index) =>
        index.key.chatId === 1 && index.key.createdAt === 1 && index.key._id === 1,
    );
    expect(hasOrderingIndex).toBe(true);
  });

  it('orders same-millisecond messages deterministically by _id', async () => {
    const chatId = new Types.ObjectId();
    const userId = new Types.ObjectId();
    const sameTime = new Date('2026-01-01T00:00:00.000Z');
    const id1 = new Types.ObjectId('650000000000000000000001');
    const id2 = new Types.ObjectId('650000000000000000000002');
    const id3 = new Types.ObjectId('650000000000000000000003');
    const id4 = new Types.ObjectId('650000000000000000000004');

    // Insert out of _id order with the exact same createdAt timestamp.
    await MessageModel.collection.insertMany([
      { _id: id3, chatId, userId, role: 'user', content: 'm3', toolsUsed: [], createdAt: sameTime, updatedAt: sameTime },
      { _id: id1, chatId, userId, role: 'user', content: 'm1', toolsUsed: [], createdAt: sameTime, updatedAt: sameTime },
      { _id: id4, chatId, userId, role: 'assistant', content: 'm4', toolsUsed: [], createdAt: sameTime, updatedAt: sameTime },
      { _id: id2, chatId, userId, role: 'assistant', content: 'm2', toolsUsed: [], createdAt: sameTime, updatedAt: sameTime },
    ]);

    const all = await dao.listByChat(chatId.toString());
    expect(all.map((m) => m.content)).toEqual(['m1', 'm2', 'm3', 'm4']);

    const recent = await dao.findRecentForChat(chatId.toString(), 2);
    expect(recent.map((m) => m.content)).toEqual(['m3', 'm4']);

    const afterFirst = await dao.listAfter(chatId.toString(), { id: id1.toString(), createdAt: sameTime }, 10);
    expect(afterFirst.map((m) => m.content)).toEqual(['m2', 'm3', 'm4']);

    const firstUser = await dao.findFirstUserMessage(chatId.toString());
    expect(firstUser?.content).toBe('m1');
  });
});
