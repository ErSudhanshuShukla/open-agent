
import { Schema, model } from 'mongoose';
import type { InferSchemaType, Types } from 'mongoose';
import { DEFAULT_RESPONSE_STYLE, responseStyleNames, type ResponseStyle } from '../agent/responseStyles.js';

/** Title a chat keeps until its first message is named. */
export const DEFAULT_CHAT_TITLE = 'New chat';

interface ChatFields {
  userId: Types.ObjectId;
  title: string;
  /** Running summary of older messages, and the last message it covers. */
  summary?: string;
  summaryThroughMessageId?: Types.ObjectId;
  summaryThroughCreatedAt?: Date;
  /** Durable cross-instance lease preventing duplicate summary LLM calls across replicas. */
  summaryLeaseOwner?: string;
  summaryLeaseUntil?: Date;
  pinnedAt: Date | null;
  disabledTools: string[];
  style: ResponseStyle;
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
    summaryLeaseOwner: { type: String },
    summaryLeaseUntil: { type: Date },
    pinnedAt: { type: Date, default: null },
    disabledTools: { type: [String], default: [] },
    style: { type: String, enum: responseStyleNames, default: DEFAULT_RESPONSE_STYLE },
  },
  {
    timestamps: true,
    toJSON: {
      transform: (_doc, record) => {
        // The summary and its lease are internal model context, so they are not sent to clients.
        const {
          _id,
          __v,
          summary,
          summaryThroughMessageId,
          summaryThroughCreatedAt,
          summaryLeaseOwner,
          summaryLeaseUntil,
          ...data
        } = record;
        void [
          __v,
          summary,
          summaryThroughMessageId,
          summaryThroughCreatedAt,
          summaryLeaseOwner,
          summaryLeaseUntil,
        ];
        return { ...data, id: _id.toString() };
      },
    },
  },
);

/** Mongoose model for a user's conversation container. */
export const ChatModel = model('Chat', chatSchema);
export type ChatRecord = InferSchemaType<typeof chatSchema>;
