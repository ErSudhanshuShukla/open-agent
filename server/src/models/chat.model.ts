import { Schema, model } from 'mongoose';
import type { InferSchemaType, Types } from 'mongoose';

/** Title a chat keeps until its first message is named. */

export const DEFAULT_CHAT_TITLE = 'New chat';

interface ChatFields {
  userId: Types.ObjectId;
  title: string;
  /** Running summary of older messages, and the last message it covers. */
  summary?: string;
  summaryThroughMessageId?: Types.ObjectId;
  summaryThroughCreatedAt?: Date;
  disabledTools: string[];
  createdAt: Date;
  updatedAt: Date;
}

const chatSchema = new Schema<ChatFields>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    title: { type: String, default: DEFAULT_CHAT_TITLE, maxlength: 80 },
    summary: { type: String, maxlength: 1500 },
    summaryThroughMessageId: { type: Schema.Types.ObjectId, ref: 'Message' },
    summaryThroughCreatedAt: { type: Date },
    disabledTools: { type: [String], default: [] },
  },
  {
    timestamps: true,
    toJSON: {
      transform: (_doc, record) => {
        // The summary is internal model context, so it is not sent to clients.
        const { _id, __v, summary, summaryThroughMessageId, summaryThroughCreatedAt, ...data } = record;
        void [__v, summary, summaryThroughMessageId, summaryThroughCreatedAt];
        return { ...data, id: _id.toString() };
      },
    },
  },
);

/** Mongoose model for a user's conversation container. */
export const ChatModel = model('Chat', chatSchema);
export type ChatRecord = InferSchemaType<typeof chatSchema>;
