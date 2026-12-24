import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose, { Types } from 'mongoose';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ChatModel } from '../models/chat.model.js';
import { ChatDAO } from './chat.dao.js';

let mongoServer: MongoMemoryServer;
const dao = new ChatDAO();

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongoServer.stop();
});

beforeEach(async () => {
  await ChatModel.deleteMany({});
});

describe('ChatDAO summary lease and persistence', () => {
  it('allows only one replica to claim a lease until it expires or is released', async () => {
    const userId = new Types.ObjectId().toString();
    const chat = await dao.create(userId);
    const chatId = chat._id.toString();
    const now = new Date('2026-01-01T00:00:00.000Z');

    const [claimA, claimB] = await Promise.all([
      dao.claimSummaryLease(chatId, 'replica-a', now, 30_000),
      dao.claimSummaryLease(chatId, 'replica-b', now, 30_000),
    ]);
    expect([claimA, claimB].filter(Boolean)).toHaveLength(1);

    const winner = claimA ? 'replica-a' : 'replica-b';
    const loser = claimA ? 'replica-b' : 'replica-a';

    // Loser cannot release winner's lease.
    await dao.releaseSummaryLease(chatId, loser);
    expect(await dao.claimSummaryLease(chatId, loser, new Date(now.getTime() + 1_000), 30_000)).toBe(false);

    // Winner can release its own lease.
    await dao.releaseSummaryLease(chatId, winner);
    expect(await dao.claimSummaryLease(chatId, loser, new Date(now.getTime() + 1_000), 30_000)).toBe(true);

    // Expired lease can be reclaimed by another replica.
    const afterExpiry = new Date(now.getTime() + 31_000);
    expect(await dao.claimSummaryLease(chatId, winner, afterExpiry, 30_000)).toBe(true);
  });

  it('requires matching checkpoint and lease owner when saving a summary, and hides internal fields in JSON', async () => {
    const userId = new Types.ObjectId().toString();
    const chat = await dao.create(userId);
    const chatId = chat._id.toString();
    const now = new Date('2026-01-01T00:00:00.000Z');
    const throughId = new Types.ObjectId().toString();

    await dao.claimSummaryLease(chatId, 'replica-a', now, 30_000);

    // Wrong lease owner cannot save.
    const wrongOwner = await dao.saveSummary(
      chatId,
      { summary: 'Stale', throughMessageId: throughId, throughCreatedAt: now },
      null,
      'replica-b',
    );
    expect(wrongOwner).toBe(false);

    // Matching owner and checkpoint succeeds and clears the lease.
    const saved = await dao.saveSummary(
      chatId,
      { summary: 'Valid summary', throughMessageId: throughId, throughCreatedAt: now },
      null,
      'replica-a',
    );
    expect(saved).toBe(true);

    const fresh = await dao.findByIdForUser(chatId, userId);
    expect(fresh?.summary).toBe('Valid summary');
    expect(fresh?.summaryLeaseOwner).toBeUndefined();
    expect(fresh?.summaryLeaseUntil).toBeUndefined();

    const json = fresh?.toJSON() as Record<string, unknown>;
    expect(json.summary).toBeUndefined();
    expect(json.summaryThroughMessageId).toBeUndefined();
    expect(json.summaryThroughCreatedAt).toBeUndefined();
    expect(json.summaryLeaseOwner).toBeUndefined();
    expect(json.summaryLeaseUntil).toBeUndefined();
  });
});
