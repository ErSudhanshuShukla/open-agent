import { MessageModel, type TokenUsage } from '../models/message.model.js';

/**
 * The last message a summary covers. Messages are ordered by creation time, then `_id` as a
 * deterministic tie-breaker for same-millisecond timestamps (note: ObjectId order is not a
 * global insertion sequence across replicas).
 */
export interface MessageCheckpoint {
  id: string;
  createdAt: Date;
}

/** Matches a chat's messages that come after the checkpoint (or all of them without one). */
export function messagesAfter(chatId: string, checkpoint?: MessageCheckpoint) {
  if (!checkpoint) return { chatId };
  return {
    chatId,
    $or: [
      { createdAt: { $gt: checkpoint.createdAt } },
      { createdAt: checkpoint.createdAt, _id: { $gt: checkpoint.id } },
    ],
  };
}

/** Provides persistence for a chat's messages. */
export class MessageDAO {
  /** Creates a user or assistant message. */
  async create(input: {
    chatId: string;
    userId: string;
    role: 'user' | 'assistant';
    content: string;
    toolsUsed?: string[];
    usage?: TokenUsage;
  }) {
    return MessageModel.create(input);
  }

  /** Lists all messages in chronological order. */
  async listByChat(chatId: string) {
    return MessageModel.find({ chatId }).sort({ createdAt: 1, _id: 1 }).exec();
  }

  /** Loads the newest messages after the optional checkpoint, returned in chronological order. */
  async findRecentForChat(chatId: string, limit: number, after?: MessageCheckpoint) {
    const messages = await MessageModel.find(messagesAfter(chatId, after))
      .sort({ createdAt: -1, _id: -1 })
      .limit(limit)
      .exec();
    return messages.reverse();
  }

  /** Counts the messages after the optional checkpoint. */
  async countAfter(chatId: string, after?: MessageCheckpoint) {
    return MessageModel.countDocuments(messagesAfter(chatId, after)).exec();
  }

  /** Lists the oldest messages after the optional checkpoint, in chronological order. */
  async listAfter(chatId: string, after: MessageCheckpoint | undefined, limit: number) {
    return MessageModel.find(messagesAfter(chatId, after)).sort({ createdAt: 1, _id: 1 }).limit(limit).exec();
  }

  /** Retrieves the earliest user message in a chat. */
  async findFirstUserMessage(chatId: string) {
    return MessageModel.findOne({ chatId, role: 'user' }).sort({ createdAt: 1, _id: 1 }).exec();
  }
}

/** Shared message persistence adapter. */
export const messageDAO = new MessageDAO();
