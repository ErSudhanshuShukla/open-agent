import { ChatModel } from '../models/chat.model.js';

/** Provides chat persistence scoped to its owner. */
export class ChatDAO {
  /** Creates an untitled chat for its owner. */
  async create(userId: string) {
    return ChatModel.create({ userId });
  }

  /** Lists a user's newest chats first, capped at fifty. */
  async listByUser(userId: string) {
    return ChatModel.find({ userId }).sort({ updatedAt: -1 }).limit(50).exec();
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

  /** Updates the chat's most-recent activity timestamp. */
  async touch(chatId: string): Promise<void> {
    await ChatModel.updateOne({ _id: chatId }, { $set: { updatedAt: new Date() } }).exec();
  }
}

/** Shared chat persistence adapter. */
export const chatDAO = new ChatDAO();
