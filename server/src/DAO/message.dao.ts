import { MessageModel, type TokenUsage } from '../models/message.model.js';
import { Types } from 'mongoose';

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

  /** Searches messages and joins their owner-scoped conversations in one aggregation. */
  async searchByUser(userId: string, query: string) {
    return MessageModel.aggregate([
      {
        $match: {
          userId: new Types.ObjectId(userId),
          $text: { $search: query },
        },
      },
      {
        $set: {
          score: { $meta: 'textScore' },
        },
      },
      {
        $sort: { score: -1 },
      },
      {
        $limit: 20,
      },
      {
        $lookup: {
          from: 'chats',
          let: { chatId: '$chatId', messageUserId: '$userId' },
          pipeline: [
            {
              $match: {
                $expr: {
                  $and: [
                    { $eq: ['$_id', '$$chatId'] },
                    { $eq: ['$userId', '$$messageUserId'] },
                  ],
                },
              },
            },
            {
              $project: { _id: 0, title: 1 },
            },
          ],
          as: 'chat',
        },
      },
      {
        $unwind: '$chat',
      },
      {
        $project: {
          _id: 1,
          chatId: 1,
          content: 1,
          chatTitle: '$chat.title',
        },
      },
    ]).exec();
  }

  /** Counts the messages after the optional checkpoint. */
  async countAfter(chatId: string, after?: MessageCheckpoint) {
    return MessageModel.countDocuments(messagesAfter(chatId, after)).exec();
  }

  /** Lists the oldest messages after the optional checkpoint, in chronological order. */
  async listAfter(chatId: string, after: MessageCheckpoint | undefined, limit: number) {
    return MessageModel.find(messagesAfter(chatId, after)).sort({ createdAt: 1, _id: 1 }).limit(limit).exec();
  }

  /** Deletes all messages belonging to a chat. */
  async deleteByChat(chatId: string): Promise<void> {
    await MessageModel.deleteMany({ chatId }).exec();
  }

  /** Finds a message inside a chat. */
  async findByIdForChat(messageId: string, chatId: string) {
    return MessageModel.findOne({ _id: messageId, chatId }).exec();
  }

  /** Gets messages up to the selected message in order. */
  async findBatchThroughMessage(
    chatId: string,
    selectedCreatedAt: Date,
    selectedId: string,
    limit: number,
    after?: { createdAt: Date; id: string },
  ) {
    const conditions: Record<string, unknown>[] = [
      {
        $or: [
          { createdAt: { $lt: selectedCreatedAt } },
          { createdAt: selectedCreatedAt, _id: { $lte: selectedId } },
        ],
      },
    ];

    if (after) {
      conditions.push({
        $or: [
          { createdAt: { $gt: after.createdAt } },
          { createdAt: after.createdAt, _id: { $gt: after.id } },
        ],
      });
    }

    return MessageModel.find({ chatId, $and: conditions })
      .sort({ createdAt: 1, _id: 1 })
      .limit(limit)
      .exec();
  }

  /** Replaces an assistant message when it belongs to the specified user and chat. */
  async updateAssistantForRegeneration(input: {
    messageId: string;
    chatId: string;
    userId: string;
    content: string;
    toolsUsed: string[];
    usage?: TokenUsage;
  }) {
    return MessageModel.findOneAndUpdate(
      {
        _id: input.messageId,
        chatId: input.chatId,
        userId: input.userId,
        role: 'assistant',
      },
      {
        $set: {
          content: input.content,
          toolsUsed: input.toolsUsed,
          ...(input.usage ? { usage: input.usage } : {}),
        },
        ...(!input.usage ? { $unset: { usage: 1 } } : {}),
      },
      { new: true, runValidators: true },
    ).exec();
  }

  /** Retrieves the earliest user message in a chat. */
  async findFirstUserMessage(chatId: string) {
    return MessageModel.findOne({ chatId, role: 'user' }).sort({ createdAt: 1, _id: 1 }).exec();
  }

  /** Lists a bounded batch of a chat's messages for its owner, oldest first. */
  async listBatchByChatForUser(
    chatId: string,
    userId: string,
    limit: number,
    after?: { createdAt: Date; id: string },
  ) {
    const filter = after
      ? {
        chatId,
        userId,
        $or: [
          { createdAt: { $gt: after.createdAt } },
          { createdAt: after.createdAt, _id: { $gt: after.id } },
        ],
      }
      : { chatId, userId };
    return MessageModel.find(filter).sort({ createdAt: 1, _id: 1 }).limit(limit).exec();
  }
}

/** Shared message persistence adapter. */
export const messageDAO = new MessageDAO();
