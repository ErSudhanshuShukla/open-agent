import { DEFAULT_RESPONSE_STYLE, type ResponseStyle } from '../agent/responseStyles.js';
import { ChatModel } from '../models/chat.model.js';

/** Provides chat persistence scoped to its owner. */
export class ChatDAO {
  /** Creates an untitled chat for its owner. */
  async create(
    userId: string,
    disabledTools: readonly string[] = [],
    style: ResponseStyle = DEFAULT_RESPONSE_STYLE,
  ) {
    return ChatModel.create({ userId, disabledTools: [...disabledTools], style });
  }

  /** Lists a user's pinned chats first, followed by recently active chats. */
  async listByUser(userId: string) {
    return ChatModel.find({ userId }).sort({ pinnedAt: -1, updatedAt: -1, _id: -1 }).limit(50).exec();
  }
  /** Pins or unpins a chat only when it belongs to the supplied user. */
  async updatePinForUser(chatId: string, userId: string, pinned: boolean) {
    return ChatModel.findOneAndUpdate(
      { _id: chatId, userId },
      { $set: { pinnedAt: pinned ? new Date() : null } },
      { new: true, runValidators: true, timestamps: false },
    ).exec();
  }

  /** Finds a chat only when it belongs to the supplied user. */
  async findByIdForUser(chatId: string, userId: string) {
    return ChatModel.findOne({ _id: chatId, userId }).exec();
  }

  /** Updates a chat title. */
  async updateTitle(chatId: string, title: string) {
    return ChatModel.findByIdAndUpdate(chatId, { $set: { title } }, { new: true }).exec();
  }

  /** Updates a chat title only when it belongs to the supplied user. */
  async updateTitleForUser(chatId: string, userId: string, title: string) {
    return ChatModel.findOneAndUpdate(
      { _id: chatId, userId },
      { $set: { title } },
      { new: true, runValidators: true },
    ).exec();
  }

  /** Updates tool settings only for the conversation's owner. */
  async updateToolsForUser(chatId: string, userId: string, disabledTools: readonly string[]) {
    return ChatModel.findOneAndUpdate(
      { _id: chatId, userId },
      { $set: { disabledTools: [...disabledTools] } },
      { new: true, runValidators: true },
    ).exec();
  }

  /** Updates the response style only for the conversation's owner, without counting it as chat activity. */
  async updateStyleForUser(chatId: string, userId: string, style: ResponseStyle) {
    return ChatModel.findOneAndUpdate(
      { _id: chatId, userId },
      { $set: { style } },
      { new: true, runValidators: true, timestamps: false },
    ).exec();
  }

  /** Updates a chat title only when its current title matches the expected value. */
  async updateTitleIfCurrent(chatId: string, currentTitle: string, newTitle: string) {
    return ChatModel.findOneAndUpdate(
      { _id: chatId, title: currentTitle },
      { $set: { title: newTitle } },
      { new: true, runValidators: true },
    ).exec();
  }

  /**
   * Atomically claims a time-bounded summary lease for this chat so only one replica runs a paid
   * summary call at a time. Returns true if the caller acquired the lease.
   */
  async claimSummaryLease(chatId: string, owner: string, now: Date, leaseMs: number): Promise<boolean> {
    const leaseUntil = new Date(now.getTime() + leaseMs);
    const result = await ChatModel.updateOne(
      {
        _id: chatId,
        $or: [
          { summaryLeaseUntil: { $exists: false } },
          { summaryLeaseUntil: null },
          { summaryLeaseUntil: { $lte: now } },
        ],
      },
      { $set: { summaryLeaseOwner: owner, summaryLeaseUntil: leaseUntil } },
      // Claiming a lease must not move the chat to the top of the list.
      { timestamps: false },
    ).exec();
    return result.modifiedCount === 1;
  }

  /** Releases a summary lease only if the caller still owns it. */
  async releaseSummaryLease(chatId: string, owner: string): Promise<void> {
    await ChatModel.updateOne(
      { _id: chatId, summaryLeaseOwner: owner },
      { $unset: { summaryLeaseOwner: '', summaryLeaseUntil: '' } },
      { timestamps: false },
    ).exec();
  }

  /**
   * Saves a summary only if the chat's checkpoint is still the one the summary was built from
   * (and, when supplied, the caller still holds the summary lease), so an older concurrent job
   * cannot overwrite a newer one. Returns whether it was saved.
   */
  async saveSummary(
    chatId: string,
    input: { summary: string; throughMessageId: string; throughCreatedAt: Date },
    expectedThroughMessageId: string | null,
    leaseOwner?: string,
  ): Promise<boolean> {
    const filter: Record<string, unknown> = {
      // Matching null also matches a chat that has no checkpoint yet.
      _id: chatId,
      summaryThroughMessageId: expectedThroughMessageId,
    };
    if (leaseOwner) filter.summaryLeaseOwner = leaseOwner;
    const result = await ChatModel.updateOne(
      filter,
      {
        $set: {
          summary: input.summary,
          summaryThroughMessageId: input.throughMessageId,
          summaryThroughCreatedAt: input.throughCreatedAt,
        },
        $unset: { summaryLeaseOwner: '', summaryLeaseUntil: '' },
      },
      // A summary update must not move the chat to the top of the list.
      { runValidators: true, timestamps: false },
    ).exec();
    return result.modifiedCount === 1;
  }

  /** Updates the chat's most-recent activity timestamp. */
  async touch(chatId: string): Promise<void> {
    await ChatModel.updateOne({ _id: chatId }, { $set: { updatedAt: new Date() } }).exec();
  }

  /** Deletes a chat by its identifier. */
  async deleteById(chatId: string): Promise<void> {
    await ChatModel.deleteOne({ _id: chatId }).exec();
  }

  /** Lists a bounded batch of a user's chats in creation order using an _id. */
  async listBatchByUser(userId: string, limit: number, afterId?: string) {
    const filter = afterId ? { userId, _id: { $gt: afterId } } : { userId };
    return ChatModel.find(filter).sort({ _id: 1 }).limit(limit).exec();
  }
}

/** Shared chat persistence adapter. */
export const chatDAO = new ChatDAO();
