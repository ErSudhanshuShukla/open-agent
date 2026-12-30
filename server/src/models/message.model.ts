import { Schema, model } from 'mongoose';
import type { InferSchemaType, Types } from 'mongoose';

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
  isEstimated?: boolean;
}

interface MessageFields {
  chatId: Types.ObjectId;
  userId: Types.ObjectId;
  role: 'user' | 'assistant';
  content: string;
  toolsUsed: string[];
  createdAt: Date;
  updatedAt: Date;
  usage?: TokenUsage;
}

const tokenUsageSchema = new Schema<TokenUsage>(
  {
    inputTokens: { type: Number, required: true },
    outputTokens: { type: Number, required: true },
    isEstimated: { type: Boolean, required: false },
  },
  { _id: false },
);

const messageSchema = new Schema<MessageFields>(
  {
    chatId: { type: Schema.Types.ObjectId, ref: 'Chat', required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    role: { type: String, enum: ['user', 'assistant'], required: true },
    content: { type: String, required: true },
    toolsUsed: { type: [String], default: [] },
    usage: { type: tokenUsageSchema, required: false },
  },
  {
    timestamps: true,
    toJSON: {
      transform: (_doc, record) => {
        const { _id, __v, ...data } = record;
        void __v;
        return { ...data, id: _id.toString() };
      },
    },
  },
);

messageSchema.index({ userId: 1, content: 'text' });
messageSchema.index({ chatId: 1, createdAt: 1, _id: 1 });
messageSchema.index({ chatId: 1, userId: 1, createdAt: 1, _id: 1 });

/** Mongoose model for persisted chat messages. */
export const MessageModel = model('Message', messageSchema);
export type MessageRecord = InferSchemaType<typeof messageSchema>;
